// Employee <-> Supabase Auth account linking (Milestone 6B): core operations only.
//
// The database client is injected (the real Prisma client in production, an in-memory fake in
// tests). No routes, UI or CLI here. Rules:
// - Employee identity always comes from the stored token, never from a client-supplied id.
// - Only SHA-256 token hashes are stored; plaintext tokens are returned once, never logged,
//   and never written to AuditLog (neither are hashes).
// - Every state change and its AuditLog row are written in the same transaction.
// - Conditional updates (updateMany + count check) make redemption single-use under concurrency;
//   the unique index on Employee.authUserId stops one Auth user from linking twice.

import { createHash, randomBytes } from 'node:crypto';
import { demoIdentityAllowed, isDemoIdentity } from './demo-identity';
import type { Prisma } from '@prisma/client';
import { isUuid } from './ids';

export const LINK_TOKEN_PREFIX = 'awl_';
export const LINK_TOKEN_TTL_MS = 30 * 60 * 1000;
export const UNLINK_REASON_LIMITS = { min: 10, max: 500 } as const;

export type LinkTokenPurpose = 'INVITE' | 'BOOTSTRAP';
export type AuditAction = 'LINK_TOKEN_ISSUE' | 'LINK_TOKEN_REVOKE' | 'ACCOUNT_LINK' | 'ACCOUNT_UNLINK';

/** Transaction client surface used here (a subset of Prisma.TransactionClient). */
export type LinkingTx = Pick<Prisma.TransactionClient, 'employee' | 'accountLinkToken' | 'employeeInvitationDelivery' | 'auditLog' | '$queryRaw' | '$executeRaw'>;

export interface LinkingDb {
  $transaction<R>(
    fn: (tx: LinkingTx) => Promise<R>,
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<R>;
}

// ---------- tokens ----------

const TOKEN_PATTERN = /^awl_[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url, no padding

export function generateLinkToken(): { token: string; tokenHash: string } {
  const token = LINK_TOKEN_PREFIX + randomBytes(32).toString('base64url');
  return { token, tokenHash: hashLinkToken(token) };
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isWellFormedLinkToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

// ---------- errors and results ----------

export type LinkingErrorCode =
  | 'INVALID_INPUT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'EMPLOYEE_INACTIVE'
  | 'IDENTITY_NOT_VERIFIED'
  | 'ALREADY_LINKED'
  | 'NOT_LINKED'
  | 'NOT_FOUNDER'
  | 'BOOTSTRAP_COMPLETED'
  | 'AUTH_USER_ALREADY_LINKED'
  | 'SELF_UNLINK'
  | 'LAST_FOUNDER'
  | 'CONFLICT';

/** Why a redemption failed. Internal only: callers must show one generic message for all of these. */
export type RedeemFailureReason =
  | 'MALFORMED_TOKEN'
  | 'DEMO_OUTSIDE_DEVELOPMENT'
  | 'UNKNOWN_TOKEN'
  | 'EXPIRED'
  | 'USED'
  | 'REVOKED'
  | 'WRONG_AUTH_USER'
  | 'EMAIL_UNCONFIRMED'
  | 'EMAIL_MISMATCH'
  | 'EMPLOYEE_INACTIVE'
  | 'EMPLOYEE_ALREADY_LINKED'
  | 'CONSUMED_CONCURRENTLY';

class LinkingError extends Error {
  constructor(readonly code: LinkingErrorCode) {
    super(code);
  }
}

class RedeemRejection extends Error {
  constructor(readonly reason: RedeemFailureReason) {
    super(reason);
  }
}

type Failure<C> = { ok: false; code: C };
const fail = <C>(code: C): Failure<C> => ({ ok: false, code });

const prismaErrorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof (error as { code: unknown }).code === 'string'
    ? (error as { code: string }).code
    : undefined;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

// PostgreSQL aborted the transaction to resolve a concurrent write: 40001 serialization failure,
// 40P01 deadlock. Nothing was committed, so the caller may retry. Prisma reports these as P2034,
// as P2010 (raw query) with meta.code, or as an unknown request error carrying the SQLSTATE.
const CONCURRENCY_SQLSTATES = ['40001', '40P01'];
const CONCURRENCY_MESSAGE = /code: ["`]?(?:40001|40P01)\b/i;

function isConcurrencyAbort(error: unknown): boolean {
  const code = prismaErrorCode(error);
  if (code === 'P2034') return true;
  const meta = typeof error === 'object' && error !== null ? (error as { meta?: { code?: unknown } }).meta : undefined;
  if (code === 'P2010' && typeof meta?.code === 'string' && CONCURRENCY_SQLSTATES.includes(meta.code)) return true;
  return error instanceof Error && CONCURRENCY_MESSAGE.test(error.message);
}

/**
 * Row-locks the given employees in a fixed (id) order before anything else is read or written, so
 * concurrent transactions touching the same rows queue instead of deadlocking (the unique
 * authUserId update and the AuditLog.userId foreign-key check would otherwise lock in opposite orders).
 */
async function lockEmployeesInIdOrder(tx: LinkingTx, ids: string[]) {
  const sorted = Array.from(new Set(ids)).sort();
  await tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id" = ANY(${sorted}::uuid[]) ORDER BY "id" FOR UPDATE`;
}

// ---------- shared checks ----------

const ACTIVE = 'ACTIVE';
/** RBAC permission for account-link administration (FOUNDER and the ELEVATED_DIRECTOR bundle; never ADMIN). */
export const LINK_ADMIN_PERMISSION = 'accounts.link.manage';
export const HR_INVITE_PERMISSION = 'employees.invite';

/**
 * Milestone 8.0: authority re-check INSIDE the mutating transaction (closes the gap between the route-level 7C check
 * and the write). Uses the database's own RBAC functions, the same ones the triggers use:
 *   - the actor is ACTIVE, linked, verified, not demo, and holds accounts.link.manage (rbac_holds_code);
 *   - if the target is an RBAC Founder (rbac_is_founder), the actor must be an RBAC Founder too.
 * The legacy Employee.role field plays no part. Any failure is FORBIDDEN.
 */
async function assertLinkAuthority(tx: LinkingTx, actorId: string, targetId: string) {
  // Interpolation order (relied on by the in-memory fake): permission code, target id, actor id.
  const rows = await tx.$queryRaw<{ allowed: boolean; actorFounder: boolean; targetFounder: boolean }[]>`
    SELECT (a."status" = 'ACTIVE' AND a."authUserId" IS NOT NULL AND NOT a."isDemo" AND a."identityVerifiedAt" IS NOT NULL
            AND public.rbac_holds_code(a."id", ${LINK_ADMIN_PERMISSION})) AS "allowed",
           public.rbac_is_founder(a."id") AS "actorFounder",
           public.rbac_is_founder(${targetId}::uuid) AS "targetFounder"
    FROM public."Employee" a WHERE a."id" = ${actorId}::uuid`;
  const r = rows[0];
  if (!r || r.allowed !== true) throw new LinkingError('FORBIDDEN');
  if (r.targetFounder === true && r.actorFounder !== true) throw new LinkingError('FORBIDDEN');
}

/** Invitation issue permits broad account-link admins or employees.invite held at ORG scope. */
async function assertInviteAuthority(tx: LinkingTx, actorId: string, targetId: string) {
  const rows = await tx.$queryRaw<{ allowed: boolean; broadLinkAdmin: boolean; actorFounder: boolean; targetFounder: boolean; targetPrivileged: boolean }[]>`
    SELECT (a."status"='ACTIVE' AND a."authUserId" IS NOT NULL AND NOT a."isDemo" AND a."identityVerifiedAt" IS NOT NULL
            AND (public.rbac_holds_code(a."id", ${LINK_ADMIN_PERMISSION})
                 OR public.awfishub_admin_holds_org_code(a."id", ${HR_INVITE_PERMISSION}))) AS "allowed",
           public.rbac_holds_code(a."id", ${LINK_ADMIN_PERMISSION}) AS "broadLinkAdmin",
           public.rbac_is_founder(a."id") AS "actorFounder",
           public.rbac_is_founder(${targetId}::uuid) AS "targetFounder",
           EXISTS (
             SELECT 1 FROM public."Employee" e WHERE e."id"=${targetId}::uuid AND e."isDemo"
             UNION ALL
             SELECT 1 FROM public."EmployeeRole" er JOIN public."Role" r ON r."id"=er."roleId"
             WHERE er."employeeId"=${targetId}::uuid AND r."isActive"
               AND public.rbac_is_active(er."revokedAt",er."validFrom",er."validTo")
               AND (r."isProtected" OR r."systemAssignOnly")
             UNION ALL
             SELECT 1 FROM public."EmployeeRole" er JOIN public."RolePermission" rp ON rp."roleId"=er."roleId"
               JOIN public."Permission" p ON p."id"=rp."permissionId"
             WHERE er."employeeId"=${targetId}::uuid AND p."isSensitive"
               AND public.rbac_is_active(er."revokedAt",er."validFrom",er."validTo")
             UNION ALL
             SELECT 1 FROM public."EmployeePermissionGrant" g JOIN public."Permission" p ON p."id"=g."permissionId"
             WHERE g."employeeId"=${targetId}::uuid AND p."isSensitive"
               AND public.rbac_is_active(g."revokedAt",g."validFrom",g."validTo")
             UNION ALL
             SELECT 1 FROM public."EmployeeBundleGrant" g JOIN public."BundlePermission" bp ON bp."bundleId"=g."bundleId"
               JOIN public."Permission" p ON p."id"=bp."permissionId"
             WHERE g."employeeId"=${targetId}::uuid AND p."isSensitive"
               AND public.rbac_is_active(g."revokedAt",g."validFrom",g."validTo")
           ) AS "targetPrivileged"
    FROM public."Employee" a WHERE a."id"=${actorId}::uuid`;
  const row = rows[0];
  if (!row || row.allowed !== true) throw new LinkingError('FORBIDDEN');
  if (row.targetFounder === true && row.actorFounder !== true) throw new LinkingError('FORBIDDEN');
  if (row.broadLinkAdmin !== true && row.targetPrivileged === true) throw new LinkingError('FORBIDDEN');
  return { broadLinkAdmin: row.broadLinkAdmin === true };
}

/** ACTIVE, linked employees who hold an active RBAC FOUNDER role (rbac_is_founder). Legacy role text is not counted. */
async function countActiveLinkedFounders(tx: LinkingTx): Promise<number> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM public."Employee" e
    WHERE e."status" = 'ACTIVE' AND e."authUserId" IS NOT NULL AND public.rbac_is_founder(e."id")`;
  return Number(rows[0]?.n ?? 0);
}

/**
 * Phase 8.3: the CLI bootstrap decision, from RBAC only (the legacy Employee.role text plays no part).
 * targetFounder: the target holds an active FOUNDER RBAC role (rbac_is_founder), which the database lets only the owner
 * assign. linkedFounders: linked employees (any status) who are RBAC Founders; any one closes the bootstrap for good.
 */
async function bootstrapFounderState(tx: LinkingTx, employeeId: string) {
  const rows = await tx.$queryRaw<{ targetFounder: boolean; linkedFounders: number }[]>`
    SELECT public.rbac_is_founder(${employeeId}::uuid) AS "targetFounder",
           (SELECT count(*)::int FROM public."Employee" e
            WHERE e."authUserId" IS NOT NULL AND public.rbac_is_founder(e."id")) AS "linkedFounders"`;
  const r = rows[0];
  return { targetFounder: r?.targetFounder === true, linkedFounders: Number(r?.linkedFounders ?? 1) };
}

/**
 * Phase 8.3 G5: may this employee be linked or invited? Demo identities (DEMO- / @awfishub.test, except the exact
 * approved ML-F01 founder identity) are allowed only when the database is marked development. Runs inside the caller's transaction; if the function is missing the statement fails,
 * the transaction aborts and the operation fails closed.
 */
async function demoLinkAllowed(tx: LinkingTx, employee: { employeeId?: string | null; email?: string | null }) {
  if (!isDemoIdentity(employee)) return true;
  const rows = await tx.$queryRaw<{ development: boolean }[]>`SELECT public.awfishub_is_development() AS "development"`;
  return demoIdentityAllowed(employee, rows[0]?.development === true);
}

async function writeAudit(
  tx: LinkingTx,
  entry: { action: AuditAction; actorId: string | null; employeeId: string; details: Record<string, unknown>; ipAddress: string | null },
) {
  await tx.auditLog.create({
    data: {
      userId: entry.actorId,
      action: entry.action,
      entity: 'Employee',
      entityId: entry.employeeId,
      details: JSON.stringify(entry.details),
      ipAddress: entry.ipAddress, // explicit: never the column's localhost default
    },
  });
}

async function revokeOutstanding(tx: LinkingTx, employeeId: string, now: Date, exceptTokenId?: string) {
  const { count } = await tx.accountLinkToken.updateMany({
    where: { employeeId, usedAt: null, revokedAt: null, ...(exceptTokenId ? { id: { not: exceptTokenId } } : {}) },
    data: { revokedAt: now },
  });
  return count;
}

// ---------- issue ----------

export type IssueInput =
  | { purpose: 'INVITE'; employeeId: string; issuedById: string; expectedAuthUserId?: string | null; ipAddress: string | null; now?: Date;
      onIssued?: (tx: LinkingTx, invitation: { tokenId: string; token: string; expiresAt: Date; employee: { id: string; email: string } }) => Promise<void> }
  | { purpose: 'BOOTSTRAP'; employeeId: string; expectedAuthUserId: string; ipAddress: string | null; now?: Date };

export type IssueResult =
  | { ok: true; token: string; tokenId: string; expiresAt: Date }
  | Failure<Exclude<LinkingErrorCode, 'NOT_LINKED' | 'SELF_UNLINK' | 'LAST_FOUNDER'>>;

/**
 * Issues a single-use link token for one employee, revoking that employee's outstanding tokens.
 * INVITE: issuer needs accounts.link.manage or ORG employees.invite (Founder targets need a Founder). BOOTSTRAP (local CLI): target must be the
 * Founder, no Founder may be linked yet, and expectedAuthUserId is mandatory.
 * The plaintext token is returned once and is never stored or logged.
 */
export async function issueLinkToken(db: LinkingDb, input: IssueInput): Promise<IssueResult> {
  const issuedById = input.purpose === 'INVITE' ? input.issuedById : null;
  const expectedAuthUserId = input.expectedAuthUserId ?? null;
  if (
    !isUuid(input.employeeId) ||
    (input.purpose === 'INVITE' && !isUuid(issuedById)) ||
    (input.purpose === 'BOOTSTRAP' && !isUuid(expectedAuthUserId)) ||
    (expectedAuthUserId !== null && !isUuid(expectedAuthUserId))
  ) {
    return fail('INVALID_INPUT');
  }

  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + LINK_TOKEN_TTL_MS);
  const { token, tokenHash } = generateLinkToken();

  try {
    return await db.$transaction(async (tx) => {
      let broadLinkAdmin = false;
      if (issuedById) {
        await lockEmployeesInIdOrder(tx, [input.employeeId]);
        broadLinkAdmin = (await assertInviteAuthority(tx, issuedById, input.employeeId)).broadLinkAdmin;
      }

      const employee = await tx.employee.findUnique({
        where: { id: input.employeeId },
        select: { id: true, employeeId: true, email: true, status: true, authUserId: true, identityVerifiedAt: true },
      });
      if (!employee) throw new LinkingError('NOT_FOUND');
      if (issuedById === employee.id) throw new LinkingError('FORBIDDEN');
      if (employee.status !== ACTIVE) throw new LinkingError('EMPLOYEE_INACTIVE');
      if (employee.authUserId !== null) throw new LinkingError('ALREADY_LINKED');
      // Migration 31 enforces identity verification for every INVITE, including Founder-issued manual links.
      // Mirror that guard here so callers get a useful eligibility result instead of a generic DB 503.
      if (input.purpose === 'INVITE' && !employee.identityVerifiedAt) throw new LinkingError('IDENTITY_NOT_VERIFIED');
      if (!(await demoLinkAllowed(tx, employee))) throw new LinkingError('FORBIDDEN');
      if (issuedById && !broadLinkAdmin && !employee.identityVerifiedAt) throw new LinkingError('FORBIDDEN');
      if (issuedById && !broadLinkAdmin && expectedAuthUserId !== null) throw new LinkingError('INVALID_INPUT');

      if (input.purpose === 'BOOTSTRAP') {
        const state = await bootstrapFounderState(tx, employee.id);
        if (!state.targetFounder) throw new LinkingError('NOT_FOUNDER');
        if (state.linkedFounders > 0) throw new LinkingError('BOOTSTRAP_COMPLETED');
      }

      if (expectedAuthUserId) {
        const holder = await tx.employee.findUnique({ where: { authUserId: expectedAuthUserId }, select: { id: true } });
        if (holder) throw new LinkingError('AUTH_USER_ALREADY_LINKED');
      }

      const activeInvitations = issuedById && !broadLinkAdmin ? await tx.accountLinkToken.findMany({
        where: { employeeId: employee.id, purpose: 'INVITE', usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true },
      }) : [];
      if (activeInvitations.length) throw new LinkingError('CONFLICT');
      const revokedPrevious = broadLinkAdmin ? await revokeOutstanding(tx, employee.id, now) : 0;
      const createdRows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO public."AccountLinkToken" ("id","employeeId","tokenHash","purpose","expectedAuthUserId","issuedById","boundEmail","expiresAt","createdAt")
        VALUES (gen_random_uuid(),${employee.id}::uuid,${tokenHash},${input.purpose},${expectedAuthUserId}::uuid,${issuedById}::uuid,
          ${input.purpose === 'INVITE' ? normalizeEmail(employee.email) : null},${expiresAt},${now})
        RETURNING "id"::text AS id`;
      const created = createdRows[0];
      if (!created) throw new Error('Invitation token insert returned no id.');
      await writeAudit(tx, {
        action: 'LINK_TOKEN_ISSUE',
        actorId: issuedById,
        employeeId: employee.id,
        details: { tokenId: created.id, purpose: input.purpose, expiresAt: expiresAt.toISOString(), boundToAuthUser: expectedAuthUserId !== null, revokedPrevious },
        ipAddress: input.ipAddress,
      });
      if (input.purpose === 'INVITE' && input.onIssued) {
        await input.onIssued(tx, { tokenId: created.id, token, expiresAt, employee: { id: employee.id, email: normalizeEmail(employee.email) } });
      }
      return { ok: true as const, token, tokenId: created.id, expiresAt };
    });
  } catch (error) {
    if (error instanceof LinkingError) return fail(error.code as Exclude<IssueResult, { ok: true }>['code']);
    if (prismaErrorCode(error) === 'P2002') return fail('ALREADY_LINKED'); // hash collision is not realistic; treat as conflict
    throw error;
  }
}

// ---------- redeem ----------

/** The Supabase Auth user as verified by the server (never taken from the request body). */
export interface VerifiedAuthUser {
  id: string;
  email: string | null | undefined;
  emailConfirmedAt: string | null | undefined;
}

export type RedeemResult =
  | { ok: true; employeeId: string }
  | { ok: false; code: 'INVALID_OR_EXPIRED'; reason: RedeemFailureReason }
  | { ok: false; code: 'CALLER_ALREADY_LINKED' };

/**
 * Redeems a link token for the verified Auth user. Every token, employee and email problem returns
 * the same public code (INVALID_OR_EXPIRED); `reason` is for server-side diagnostics/tests only.
 * The result never contains the Auth user id.
 */
export async function redeemLinkToken(
  db: LinkingDb,
  input: { token: unknown; authUser: VerifiedAuthUser; ipAddress: string | null; now?: Date },
): Promise<RedeemResult> {
  const invalid = (reason: RedeemFailureReason): RedeemResult => ({ ok: false, code: 'INVALID_OR_EXPIRED', reason });
  const { authUser } = input;
  if (!isWellFormedLinkToken(input.token) || !isUuid(authUser.id)) return invalid('MALFORMED_TOKEN');

  const now = input.now ?? new Date();
  const tokenHash = hashLinkToken(input.token);

  try {
    return await db.$transaction(async (tx) => {
      // The caller already owns an employee profile: nothing to link (only reveals their own state).
      const existing = await tx.employee.findUnique({ where: { authUserId: authUser.id }, select: { id: true } });
      if (existing) throw new LinkingError('AUTH_USER_ALREADY_LINKED');

      const tokenRows = await tx.$queryRaw<{
        id: string; employeeId: string; purpose: string; expectedAuthUserId: string | null; boundEmail: string | null;
        expiresAt: Date; usedAt: Date | null; revokedAt: Date | null;
      }[]>`
        SELECT "id"::text AS id,"employeeId"::text AS "employeeId","purpose","expectedAuthUserId"::text AS "expectedAuthUserId",
          "boundEmail","expiresAt","usedAt","revokedAt"
        FROM public."AccountLinkToken" WHERE "tokenHash"=${tokenHash}`;
      const token = tokenRows[0] ?? null;
      if (!token) throw new RedeemRejection('UNKNOWN_TOKEN');
      if (token.usedAt) throw new RedeemRejection('USED');
      if (token.revokedAt) throw new RedeemRejection('REVOKED');
      if (token.expiresAt.getTime() <= now.getTime()) throw new RedeemRejection('EXPIRED');
      if (token.expectedAuthUserId && token.expectedAuthUserId !== authUser.id) throw new RedeemRejection('WRONG_AUTH_USER');
      if (!authUser.emailConfirmedAt) throw new RedeemRejection('EMAIL_UNCONFIRMED');

      // Employee identity comes from the token only.
      const employee = await tx.employee.findUnique({
        where: { id: token.employeeId },
        select: { id: true, employeeId: true, email: true, status: true, authUserId: true },
      });
      if (!employee) throw new RedeemRejection('UNKNOWN_TOKEN');
      if (employee.status !== ACTIVE) throw new RedeemRejection('EMPLOYEE_INACTIVE');
      if (employee.authUserId !== null) throw new RedeemRejection('EMPLOYEE_ALREADY_LINKED');
      if (!authUser.email || normalizeEmail(authUser.email) !== normalizeEmail(employee.email)
          || (token.purpose === 'INVITE' && (!token.boundEmail || normalizeEmail(authUser.email) !== token.boundEmail))) {
        throw new RedeemRejection('EMAIL_MISMATCH');
      }
      if (!(await demoLinkAllowed(tx, employee))) throw new RedeemRejection('DEMO_OUTSIDE_DEVELOPMENT');

      // Consume: only succeeds if the token is still unused, unrevoked and unexpired at write time.
      const consumed = await tx.accountLinkToken.updateMany({
        where: { id: token.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now, usedByAuthUserId: authUser.id },
      });
      if (consumed.count !== 1) throw new RedeemRejection('CONSUMED_CONCURRENTLY');

      // Link: only an ACTIVE, still-unlinked employee. A unique violation (P2002) means this Auth
      // user was linked elsewhere concurrently; the whole transaction rolls back.
      const linked = await tx.employee.updateMany({
        where: { id: employee.id, authUserId: null, status: ACTIVE },
        data: { authUserId: authUser.id },
      });
      if (linked.count !== 1) throw new RedeemRejection('CONSUMED_CONCURRENTLY');

      const revokedOthers = await revokeOutstanding(tx, employee.id, now, token.id);
      await writeAudit(tx, {
        action: 'ACCOUNT_LINK',
        actorId: employee.id,
        employeeId: employee.id,
        details: { tokenId: token.id, purpose: token.purpose, authUserId: authUser.id, revokedOthers },
        ipAddress: input.ipAddress,
      });
      return { ok: true as const, employeeId: employee.id };
    });
  } catch (error) {
    if (error instanceof RedeemRejection) return invalid(error.reason);
    if (error instanceof LinkingError && error.code === 'AUTH_USER_ALREADY_LINKED') return { ok: false, code: 'CALLER_ALREADY_LINKED' };
    if (prismaErrorCode(error) === 'P2002') return { ok: false, code: 'CALLER_ALREADY_LINKED' };
    throw error;
  }
}

// ---------- revoke ----------

export type RevokeResult = { ok: true; revoked: number } | Failure<'INVALID_INPUT' | 'FORBIDDEN' | 'NOT_FOUND'>;

/** Revokes every outstanding token for an employee (accounts.link.manage, re-checked in the transaction). Audited when anything was revoked. */
export async function revokeLinkTokens(
  db: LinkingDb,
  input: { employeeId: string; actorId: string; ipAddress: string | null; now?: Date },
): Promise<RevokeResult> {
  if (!isUuid(input.employeeId) || !isUuid(input.actorId)) return fail('INVALID_INPUT');
  const now = input.now ?? new Date();
  try {
    return await db.$transaction(async (tx) => {
      await assertLinkAuthority(tx, input.actorId, input.employeeId);
      const employee = await tx.employee.findUnique({ where: { id: input.employeeId }, select: { id: true } });
      if (!employee) throw new LinkingError('NOT_FOUND');
      const revoked = await revokeOutstanding(tx, employee.id, now);
      if (revoked > 0) {
        await writeAudit(tx, { action: 'LINK_TOKEN_REVOKE', actorId: input.actorId, employeeId: employee.id, details: { revoked }, ipAddress: input.ipAddress });
      }
      return { ok: true as const, revoked };
    });
  } catch (error) {
    if (error instanceof LinkingError) return fail(error.code as 'FORBIDDEN' | 'NOT_FOUND');
    throw error;
  }
}

// ---------- unlink ----------

export type UnlinkResult =
  | { ok: true }
  | Failure<'INVALID_INPUT' | 'FORBIDDEN' | 'NOT_FOUND' | 'NOT_LINKED' | 'SELF_UNLINK' | 'LAST_FOUNDER' | 'CONFLICT'>;

/**
 * Removes an employee's Auth link (accounts.link.manage, re-checked in the transaction) with a required
 * reason. Refuses self-unlink and any unlink that would leave no ACTIVE linked RBAC Founder. Runs SERIALIZABLE and first row-locks the
 * actor and target in id order, so two Founders unlinking each other queue instead of deadlocking;
 * the later one fails serialization and gets CONFLICT (as does any 40001/40P01 abort).
 * The previous Auth user id is kept in the audit record; audit history is never modified.
 */
export async function unlinkEmployee(
  db: LinkingDb,
  input: { employeeId: string; actorId: string; reason: unknown; ipAddress: string | null; now?: Date },
): Promise<UnlinkResult> {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (
    !isUuid(input.employeeId) ||
    !isUuid(input.actorId) ||
    reason.length < UNLINK_REASON_LIMITS.min ||
    reason.length > UNLINK_REASON_LIMITS.max
  ) {
    return fail('INVALID_INPUT');
  }
  if (input.employeeId === input.actorId) return fail('SELF_UNLINK');
  const now = input.now ?? new Date();

  try {
    return await db.$transaction(
      async (tx) => {
        await lockEmployeesInIdOrder(tx, [input.actorId, input.employeeId]);
        await assertLinkAuthority(tx, input.actorId, input.employeeId);
        const target = await tx.employee.findUnique({
          where: { id: input.employeeId },
          select: { id: true, authUserId: true },
        });
        if (!target) throw new LinkingError('NOT_FOUND');
        if (target.authUserId === null) throw new LinkingError('NOT_LINKED');
        const previousAuthUserId = target.authUserId;

        const updated = await tx.employee.updateMany({
          where: { id: target.id, authUserId: previousAuthUserId },
          data: { authUserId: null },
        });
        if (updated.count !== 1) throw new LinkingError('CONFLICT');

        // RBAC Founders only (rbac_is_founder), counted after the update, inside this SERIALIZABLE transaction.
        const remainingFounders = await countActiveLinkedFounders(tx);
        if (remainingFounders < 1) throw new LinkingError('LAST_FOUNDER');

        const revokedTokens = await revokeOutstanding(tx, target.id, now);
        await writeAudit(tx, {
          action: 'ACCOUNT_UNLINK',
          actorId: input.actorId,
          employeeId: target.id,
          details: { reason, previousAuthUserId, revokedTokens },
          ipAddress: input.ipAddress,
        });
        return { ok: true as const };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (error) {
    if (error instanceof LinkingError) return fail(error.code as Exclude<UnlinkResult, { ok: true }>['code']);
    if (isConcurrencyAbort(error)) return fail('CONFLICT'); // serialization failure or deadlock: retry
    throw error;
  }
}

// ---------- status ----------

export type LinkStatusResult =
  | {
      ok: true;
      status: {
        employeeId: string;
        employeeCode: string;
        name: string;
        employeeStatus: string;
        linked: boolean;
        /** Outstanding (unused, unrevoked, unexpired) invitation, if any. Never the token or its hash. */
        pendingLink: { purpose: string; expiresAt: Date } | null;
      };
    }
  | Failure<'INVALID_INPUT' | 'NOT_FOUND'>;

/**
 * Link state of one employee for the status endpoint (accounts.link.manage). Reports only whether a link
 * exists, never the Auth user id. Authorization is the caller's job (7C, accounts.link.manage).
 */
export async function getLinkStatus(db: LinkingDb, input: { employeeId: string; now?: Date }): Promise<LinkStatusResult> {
  if (!isUuid(input.employeeId)) return fail('INVALID_INPUT');
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({
      where: { id: input.employeeId },
      select: { id: true, employeeId: true, name: true, status: true, authUserId: true },
    });
    if (!employee) return fail('NOT_FOUND');
    const pending = await tx.accountLinkToken.findMany({
      where: { employeeId: employee.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      select: { purpose: true, expiresAt: true },
    });
    const latest = pending.reduce<(typeof pending)[number] | null>(
      (best, t) => (best === null || t.expiresAt.getTime() > best.expiresAt.getTime() ? t : best),
      null,
    );
    return {
      ok: true as const,
      status: {
        employeeId: employee.id,
        employeeCode: employee.employeeId,
        name: employee.name,
        employeeStatus: employee.status,
        linked: employee.authUserId !== null,
        pendingLink: latest ? { purpose: latest.purpose, expiresAt: latest.expiresAt } : null,
      },
    };
  });
}

// ---------- list (Founder account management) ----------

export interface EmployeeLinkSummary {
  employeeId: string;
  employeeCode: string;
  name: string;
  /** Work email: needed by the Founder to send the Supabase invitation. Requires accounts.link.manage. */
  email: string;
  employeeStatus: string;
  linked: boolean;
  pendingLink: { purpose: string; expiresAt: Date } | null;
}

/**
 * Link state of every employee for the list endpoint (accounts.link.manage), in two queries (no N+1):
 * all employees, then all outstanding tokens (unused, unrevoked, expiresAt > now). Never returns
 * the Auth user id, token hashes or tokens. Authorization is the caller's job (7C, accounts.link.manage).
 */
export async function listLinkStatuses(db: LinkingDb, input: { now?: Date } = {}): Promise<EmployeeLinkSummary[]> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const employees = await tx.employee.findMany({
      select: { id: true, employeeId: true, name: true, email: true, status: true, authUserId: true },
      orderBy: { employeeId: 'asc' },
    });
    const pending = await tx.accountLinkToken.findMany({
      where: { usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      select: { employeeId: true, purpose: true, expiresAt: true },
    });
    const latestByEmployee = new Map<string, { purpose: string; expiresAt: Date }>();
    for (const t of pending) {
      const current = latestByEmployee.get(t.employeeId);
      if (!current || t.expiresAt.getTime() > current.expiresAt.getTime()) latestByEmployee.set(t.employeeId, { purpose: t.purpose, expiresAt: t.expiresAt });
    }
    return employees.map((e) => ({
      employeeId: e.id,
      employeeCode: e.employeeId,
      name: e.name,
      email: e.email,
      employeeStatus: e.status,
      linked: e.authUserId !== null,
      pendingLink: latestByEmployee.get(e.id) ?? null,
    }));
  });
}
