// HTTP handlers for account linking. Pure: Supabase, Prisma and the identity resolver are
// injected, so every branch is testable offline. Route files only wire real dependencies.
//
// Rules enforced here:
// - Every state-changing request must be same-origin (CSRF defence for cookie sessions).
// - The acting administrator comes only from the verified session (7C), never from the request.
// - The employee comes only from the route parameter (admin) or from the token (redeem).
// - Responses are no-store. No tokens, hashes or Auth user ids are logged; Auth user ids are never
//   returned. Redemption failures share one generic message (no reason is revealed).
import { NextResponse } from 'next/server';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';
import { AUTH_ERRORS } from './auth-core';
import {
  assertCanMutateEmployee,
  AUTHZ_ERRORS,
  canAccessRecord,
  hasPermission,
  type ActorContext,
  type ContextResult,
  type EmployeeMutation,
  type GrantTarget,
} from './authz-core';
import { isUuid } from './ids';
import type {
  EmployeeLinkSummary,
  IssueResult,
  LinkingErrorCode,
  LinkStatusResult,
  RedeemResult,
  RevokeResult,
  UnlinkResult,
  VerifiedAuthUser,
} from './account-linking';
import { LINK_ADMIN_PERMISSION } from './account-linking';

export const LINK_LIMITS = { maxBodyBytes: 2048 } as const;

export const LINK_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidInput: 'Invalid request.',
  invalidLink: 'This link is invalid or has expired.',
  callerLinked: 'Your account is already linked to an employee profile.',
  unavailable: 'Account linking is temporarily unavailable.',
} as const;

/** Public message and status per core error code (admin endpoints). */
const CODE_RESPONSES: Record<LinkingErrorCode, { status: number; error: string }> = {
  INVALID_INPUT: { status: 400, error: LINK_ERRORS.invalidInput },
  FORBIDDEN: { status: 403, error: AUTHZ_ERRORS.forbidden },
  NOT_FOUND: { status: 404, error: 'Employee not found.' },
  EMPLOYEE_INACTIVE: { status: 409, error: 'The employee is not active.' },
  IDENTITY_NOT_VERIFIED: { status: 409, error: 'A Founder must verify the employee identity before an invitation can be issued.' },
  ALREADY_LINKED: { status: 409, error: 'The employee is already linked to an account.' },
  NOT_LINKED: { status: 409, error: 'The employee is not linked to an account.' },
  NOT_FOUNDER: { status: 400, error: LINK_ERRORS.invalidInput },
  BOOTSTRAP_COMPLETED: { status: 409, error: 'Founder bootstrap has already been completed.' },
  AUTH_USER_ALREADY_LINKED: { status: 409, error: 'That account is already linked to another employee.' },
  SELF_UNLINK: { status: 400, error: 'You cannot unlink your own account.' },
  LAST_FOUNDER: { status: 409, error: 'The last active Founder account cannot be unlinked.' },
  CONFLICT: { status: 409, error: 'The request conflicted with a concurrent change. Please retry.' },
};

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
const codeResponse = (code: LinkingErrorCode) => json({ error: CODE_RESPONSES[code].error }, CODE_RESPONSES[code].status);

// ---------- request helpers ----------

const IP_PATTERN = /^[0-9A-Fa-f:.]{2,45}$/;

/**
 * Best-effort client IP for audit records only (never for authorization). Uses the first
 * X-Forwarded-For entry set by the hosting proxy; a client can forge it where no trusted proxy
 * overwrites the header, so treat it as informational. Invalid values become null.
 */
export function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const candidate = forwarded || request.headers.get('x-real-ip')?.trim();
  return candidate && IP_PATTERN.test(candidate) ? candidate : null;
}

type BodyResult = { ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse };

/** Reads a small JSON object body. `optional`: an empty body is treated as {}. */
async function readJsonObject(request: Request, optional = false): Promise<BodyResult> {
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > LINK_LIMITS.maxBodyBytes) return { ok: false, response: json({ error: LINK_ERRORS.tooLarge }, 413) };
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: json({ error: LINK_ERRORS.invalidInput }, 400) };
  }
  if (raw.length > LINK_LIMITS.maxBodyBytes) return { ok: false, response: json({ error: LINK_ERRORS.tooLarge }, 413) };
  if (raw.trim() === '' && optional) return { ok: true, body: {} };
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return { ok: false, response: json({ error: LINK_ERRORS.contentType }, 415) };
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, response: json({ error: LINK_ERRORS.invalidInput }, 400) };
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, response: json({ error: LINK_ERRORS.invalidInput }, 400) };
  }
  return { ok: true, body: body as Record<string, unknown> };
}

async function guarded(run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch {
    return json({ error: LINK_ERRORS.unavailable }, 503); // never echo database or library errors
  }
}

// ---------- redeem (any signed-in user) ----------

/** Verified Supabase user for redemption, including the email fields the token check needs. */
export interface LinkAuthLookup {
  user: { id: string; email?: string | null; emailConfirmedAt?: string | null } | null;
  error: { name?: string; status?: number } | null;
}

export interface RedeemDeps {
  /** Verifies the session with Supabase Auth; null when Supabase is not configured. */
  getVerifiedUser: (() => Promise<LinkAuthLookup>) | null;
  redeem: (input: { token: unknown; authUser: VerifiedAuthUser; ipAddress: string | null }) => Promise<RedeemResult>;
}

const isAuthServiceError = (error: { name?: string; status?: number }) =>
  error.name === 'AuthRetryableFetchError' || (typeof error.status === 'number' && error.status >= 500);

/** POST /api/auth/link — body { token }. Links the signed-in Auth user to the token's employee. */
export async function handleRedeemLink(request: Request, deps: RedeemDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return json({ error: LINK_ERRORS.origin }, 403);
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const { token } = parsed.body;
  if (typeof token !== 'string' || token.length === 0 || token.length > 200) {
    return json({ error: LINK_ERRORS.invalidLink }, 400);
  }

  if (!deps.getVerifiedUser) return json({ error: AUTH_ERRORS.unavailable }, 503);
  let lookup: LinkAuthLookup;
  try {
    lookup = await deps.getVerifiedUser();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (lookup.error) {
    return isAuthServiceError(lookup.error)
      ? json({ error: AUTH_ERRORS.unavailable }, 503)
      : json({ error: AUTH_ERRORS.unauthenticated }, 401);
  }
  if (!lookup.user || !isUuid(lookup.user.id)) return json({ error: AUTH_ERRORS.unauthenticated }, 401);

  const authUser: VerifiedAuthUser = {
    id: lookup.user.id,
    email: lookup.user.email ?? null,
    emailConfirmedAt: lookup.user.emailConfirmedAt ?? null,
  };
  return guarded(async () => {
    const result = await deps.redeem({ token, authUser, ipAddress: getClientIp(request) });
    if (result.ok) return json({ linked: true }, 200);
    if (result.code === 'CALLER_ALREADY_LINKED') return json({ error: LINK_ERRORS.callerLinked }, 409);
    return json({ error: LINK_ERRORS.invalidLink }, 400); // one message for every token/employee/email reason
  });
}

// ---------- account-link administration (Milestone 8.0: 7C authorization) ----------
//
// Order for every admin handler: same-origin (writes) -> verified actor holding accounts.link.manage -> UUID ->
// trusted target from the database -> Founder-record guard (writes) -> record-access check -> body -> core.
// The core re-checks the actor's authority inside the mutating transaction (assertLinkAuthority).

export interface AdminDeps {
  /** 7C: the verified-session actor, who must hold accounts.link.manage (requirePermission). */
  authorize: () => Promise<ContextResult>;
}

export interface TargetDeps {
  /** The target employee from the database (null if none), with its RBAC Founder flag. Never from the request. */
  loadTarget: (employeeId: string) => Promise<GrantTarget | null>;
}

type AuthorityCheck = { ok: true; ctx: ActorContext } | { ok: false; response: NextResponse };

async function checkAuthority(authorize: AdminDeps['authorize']): Promise<AuthorityCheck> {
  let result: ContextResult;
  try {
    result = await authorize();
  } catch {
    return { ok: false, response: json({ error: AUTH_ERRORS.unavailable }, 503) };
  }
  if (!result.ok) return { ok: false, response: json({ error: result.error }, result.status) };
  // Defence in depth: the wiring must have required the permission; refuse if it did not.
  if (!hasPermission(result.ctx, LINK_ADMIN_PERMISSION)) return { ok: false, response: json({ error: AUTHZ_ERRORS.forbidden }, 403) };
  return { ok: true, ctx: result.ctx };
}

type TargetCheck = { ok: true; target: GrantTarget } | { ok: false; response: NextResponse };

/**
 * Validates the id (no query for a malformed one), loads the target from the database and applies the 7C record rules.
 * Writes also apply the Founder-record protection: only a Founder may change the Founder's account (reads are allowed).
 */
async function checkTarget(ctx: ActorContext, employeeId: string, deps: TargetDeps, mutation: EmployeeMutation | null): Promise<TargetCheck> {
  if (!isUuid(employeeId)) return { ok: false, response: codeResponse('NOT_FOUND') };
  let target: GrantTarget | null;
  try {
    target = await deps.loadTarget(employeeId);
  } catch {
    return { ok: false, response: json({ error: LINK_ERRORS.unavailable }, 503) };
  }
  if (!target || target.id !== employeeId) return { ok: false, response: codeResponse('NOT_FOUND') };
  if (mutation) {
    const guard = assertCanMutateEmployee(ctx, target, mutation);
    if (!guard.ok) return { ok: false, response: json({ error: guard.error }, guard.status) };
  }
  const decision = canAccessRecord(ctx, LINK_ADMIN_PERMISSION, { employeeIds: [target.id], isFounderRecord: target.isFounder }, mutation ? 'write' : 'read');
  if (decision === 'forbidden') return { ok: false, response: json({ error: AUTHZ_ERRORS.forbidden }, 403) };
  if (decision === 'not_found') return { ok: false, response: codeResponse('NOT_FOUND') };
  return { ok: true, target };
}

export interface IssueDeps extends AdminDeps, TargetDeps {
  issue: (input: { employeeId: string; issuedById: string; expectedAuthUserId: string | null; ipAddress: string | null }) => Promise<IssueResult>;
}

/**
 * POST /api/admin/employees/[id]/link-token — optional body { expectedAuthUserId }.
 * Issues a single-use, 30-minute invitation (revoking older ones). The token is returned once and
 * must be delivered to the employee as /link#token=... (fragment: never sent to any server).
 */
export async function handleIssueLinkToken(request: Request, employeeId: string, deps: IssueDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return json({ error: LINK_ERRORS.origin }, 403);
  const actor = await checkAuthority(deps.authorize);
  if (!actor.ok) return actor.response;
  const target = await checkTarget(actor.ctx, employeeId, deps, 'link_account');
  if (!target.ok) return target.response;
  const parsed = await readJsonObject(request, true);
  if (!parsed.ok) return parsed.response;
  const expected = parsed.body.expectedAuthUserId ?? null;
  if (expected !== null && !isUuid(expected)) return codeResponse('INVALID_INPUT');

  return guarded(async () => {
    const result = await deps.issue({ employeeId, issuedById: actor.ctx.actorId, expectedAuthUserId: expected, ipAddress: getClientIp(request) });
    if (!result.ok) return codeResponse(result.code);
    return json({ linkPath: `/link#token=${result.token}`, expiresAt: result.expiresAt.toISOString() }, 201);
  });
}

export interface RevokeDeps extends AdminDeps, TargetDeps {
  revoke: (input: { employeeId: string; actorId: string; ipAddress: string | null }) => Promise<RevokeResult>;
}

/** DELETE /api/admin/employees/[id]/link-token — revokes every outstanding invitation. Idempotent. A link_account mutation. */
export async function handleRevokeLinkTokens(request: Request, employeeId: string, deps: RevokeDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return json({ error: LINK_ERRORS.origin }, 403);
  const actor = await checkAuthority(deps.authorize);
  if (!actor.ok) return actor.response;
  const target = await checkTarget(actor.ctx, employeeId, deps, 'link_account');
  if (!target.ok) return target.response;

  return guarded(async () => {
    const result = await deps.revoke({ employeeId, actorId: actor.ctx.actorId, ipAddress: getClientIp(request) });
    if (!result.ok) return codeResponse(result.code);
    return json({ revoked: result.revoked }, 200);
  });
}

export interface UnlinkDeps extends AdminDeps, TargetDeps {
  unlink: (input: { employeeId: string; actorId: string; reason: unknown; ipAddress: string | null }) => Promise<UnlinkResult>;
}

/** DELETE /api/admin/employees/[id]/auth-link — body { reason } (10–500 characters). PostgreSQL only; no Supabase call. */
export async function handleUnlinkEmployee(request: Request, employeeId: string, deps: UnlinkDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return json({ error: LINK_ERRORS.origin }, 403);
  const actor = await checkAuthority(deps.authorize);
  if (!actor.ok) return actor.response;
  const target = await checkTarget(actor.ctx, employeeId, deps, 'unlink_account');
  if (!target.ok) return target.response;
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;

  return guarded(async () => {
    const result = await deps.unlink({ employeeId, actorId: actor.ctx.actorId, reason: parsed.body.reason, ipAddress: getClientIp(request) });
    if (!result.ok) return codeResponse(result.code);
    return json({ unlinked: true }, 200);
  });
}

export interface StatusDeps extends AdminDeps, TargetDeps {
  status: (input: { employeeId: string }) => Promise<LinkStatusResult>;
}

/** GET /api/admin/employees/[id]/link-status — linked yes/no and any pending invitation expiry. Founder records are readable. */
export async function handleLinkStatus(employeeId: string, deps: StatusDeps): Promise<NextResponse> {
  const actor = await checkAuthority(deps.authorize);
  if (!actor.ok) return actor.response;
  const target = await checkTarget(actor.ctx, employeeId, deps, null);
  if (!target.ok) return target.response;

  return guarded(async () => {
    const result = await deps.status({ employeeId });
    if (!result.ok) return codeResponse(result.code);
    const { pendingLink, ...rest } = result.status;
    return json({ ...rest, pendingLink: pendingLink ? { purpose: pendingLink.purpose, expiresAt: pendingLink.expiresAt.toISOString() } : null }, 200);
  });
}

export interface ListDeps extends AdminDeps {
  list: () => Promise<EmployeeLinkSummary[]>;
}

/**
 * GET /api/admin/employees/link-status — every employee with email, link state and any pending
 * invitation. Requires accounts.link.manage; emails are exposed nowhere else. Fields are copied
 * explicitly so nothing else can leak into the response. Not audited (approved decision, 8.0).
 */
export async function handleListLinkStatuses(deps: ListDeps): Promise<NextResponse> {
  const actor = await checkAuthority(deps.authorize);
  if (!actor.ok) return actor.response;
  return guarded(async () => {
    const rows = await deps.list();
    const employees = rows.map((r) => ({
      employeeId: r.employeeId,
      employeeCode: r.employeeCode,
      name: r.name,
      email: r.email,
      employeeStatus: r.employeeStatus,
      linked: r.linked,
      pendingLink: r.pendingLink ? { purpose: r.pendingLink.purpose, expiresAt: r.pendingLink.expiresAt.toISOString() } : null,
    }));
    return json({ employees }, 200);
  });
}
