// Milestones 8.1g/8.1h: employee transfers and lifecycle on the 7C authorization core.
//   PATCH /api/employees/[id]/department   transfer        body { departmentId: uuid, reason: string }
//   POST  /api/employees/[id]/deactivate    deactivation    body { reason: string }
//   POST  /api/employees/[id]/reactivate    reactivation    body { reason: string }
//   PATCH /api/employees/[id]               profile update  body: subset of name, designation, phone, avatarUrl, joiningDate (8.1i)
//
// Still LOCKED: employee creation (no approved employee-number scheme; the approved rule forbids employeeId in a request
// body). Reporting-line changes live in reporting-mutations.ts (8.1j, hierarchy.manage).
//
// Order: same-origin -> verified actor holding employees.manage -> route id -> body -> ONE transaction that locks, in a
// fixed order, every department row involved (sorted by id, FOR UPDATE) and then the employee row (FOR UPDATE), re-reads
// everything under those locks, applies the record-level rules (employees.manage over THIS employee, Founder-record
// protection), writes the change, clears any department-head assignment the change would make stale, and writes every
// audit row. A rejected or failed request writes nothing. The lock order matches 8.1f (department first, then employee),
// so a concurrent head assignment, department deactivation or second employee change either waits or aborts (409).
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import {
  AUTHZ_ERRORS,
  assertCanMutateEmployee,
  canAccessRecord,
  hasPermission,
  pickWritable,
  type ActorContext,
  type ContextResult,
  type EmployeeMutation,
} from './authz-core';
import { getClientIp } from './account-link-handlers';
import { isUuid } from './ids';
import { canSeeEmail, visibleManager } from './employee-directory';
import { DETAIL_SELECT, toDetailEntry, type DetailRow } from './employee-detail';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';

export const EMPLOYEE_MANAGE_PERMISSION = 'employees.manage';
export const TRANSFER_FIELDS = ['departmentId'] as const;
const REASON_LIMITS = { min: 3, max: 500 } as const;
export const EMPLOYEE_MUTATION_LIMITS = { maxBodyBytes: 2048 } as const;

export const EMPLOYEE_MUTATION_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidBody: 'The request body must be a JSON object.',
  invalidFields: 'The request contains fields that cannot be set here.',
  invalid: 'The request is invalid.',
  employeeNotFound: 'Employee not found.',
  departmentNotFound: 'Department not found.',
  destinationForbidden: 'You cannot move employees into that department.',
  destinationInactive: 'The destination department is inactive.',
  departmentInactive: "The employee's department is inactive. Reactivate the department first.",
  hasActiveAccess: 'Revoke every active role and grant of this employee before deactivating them.',
  selfDeactivation: 'You cannot deactivate your own account.',
  invalidTransition: 'Only an inactive employee can be reactivated.',
  reasonRequired: 'Provide a reason between 3 and 500 characters.',
  emptyProfile: 'Provide at least one of: name, designation, phone, avatarUrl, joiningDate.',
  conflict: 'The request conflicted with a concurrent change. Please retry.',
  unavailable: 'Employee records are temporarily unavailable.',
} as const;

const json = (body: unknown, status: number, extra?: Record<string, unknown>) =>
  NextResponse.json(extra ? { ...(body as object), ...extra } : body, { status, headers: NO_STORE_HEADERS });
const fail = (status: number, error: string) => json({ error }, status);

// ---------- persistence ----------

export type EmployeeTx = Pick<Prisma.TransactionClient, 'employee' | 'department' | 'auditLog' | '$queryRaw'>;
export interface EmployeeDb {
  $transaction<R>(fn: (tx: EmployeeTx) => Promise<R>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel }): Promise<R>;
}

/** The target as the record-level rules need it (read under the employee row lock). */
export type LockedEmployee = { id: string; status: string; departmentId: string | null; isFounder: boolean };
type LockedDepartment = { id: string; isActive: boolean; headOfDepartmentId: string | null };

/** Unlocked first read: which department rows must be locked (own department and every department this person heads). */
async function preRead(tx: EmployeeTx, employeeId: string) {
  const rows = await tx.$queryRaw<{ id: string; departmentId: string | null }[]>`
    /* employee:read */ SELECT e."id"::text AS id, e."departmentId"::text AS "departmentId" FROM public."Employee" e WHERE e."id" = ${employeeId}::uuid`;
  if (!rows[0]) return null;
  const headed = await headedDepartments(tx, employeeId);
  return { departmentId: rows[0].departmentId, headed };
}

async function headedDepartments(tx: EmployeeTx, employeeId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    /* department:headed */ SELECT d."id"::text AS id FROM public."Department" d WHERE d."headOfDepartmentId" = ${employeeId}::uuid ORDER BY d."id"`;
  return rows.map((r) => r.id).sort();
}

/** Locks department rows in ascending id order (the same order everywhere, to avoid deadlocks). */
async function lockDepartments(tx: EmployeeTx, ids: string[]): Promise<Map<string, LockedDepartment>> {
  const sorted = Array.from(new Set(ids)).sort();
  if (sorted.length === 0) return new Map();
  const rows = await tx.$queryRaw<LockedDepartment[]>`
    /* department:lock */ SELECT d."id"::text AS id, d."isActive" AS "isActive", d."headOfDepartmentId"::text AS "headOfDepartmentId"
    FROM public."Department" d WHERE d."id" = ANY(${sorted}::uuid[]) ORDER BY d."id" FOR UPDATE`;
  return new Map(rows.map((r) => [r.id, r]));
}

async function lockEmployee(tx: EmployeeTx, employeeId: string): Promise<LockedEmployee | null> {
  const rows = await tx.$queryRaw<LockedEmployee[]>`
    /* employee:lock */ SELECT e."id"::text AS id, e."status" AS status, e."departmentId"::text AS "departmentId",
           public.rbac_is_founder(e."id") AS "isFounder"
    FROM public."Employee" e WHERE e."id" = ${employeeId}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

export type AuditEntry = { action: string; entity: 'Employee' | 'Department'; entityId: string; actorId: string; details: Record<string, unknown>; ipAddress: string | null };
export async function writeAudit(tx: EmployeeTx, e: AuditEntry) {
  await tx.auditLog.create({
    data: { userId: e.actorId, action: e.action, entity: e.entity, entityId: e.entityId, details: JSON.stringify(e.details), ipAddress: e.ipAddress },
  });
}

/** Clears (and audits) every head assignment of this employee except `keep`, inside the transaction. */
async function clearHeads(tx: EmployeeTx, employeeId: string, departmentIds: string[], reason: string, command: Command, keep: string | null = null) {
  for (const id of departmentIds.filter((d) => d !== keep)) {
    await tx.department.update({ where: { id }, data: { headOfDepartmentId: null }, select: { id: true } });
    await writeAudit(tx, {
      action: 'DEPARTMENT_HEAD_CLEAR', entity: 'Department', entityId: id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { previousHeadId: employeeId, newHeadId: null, reason },
    });
  }
}

const prismaCode = (error: unknown) => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined);
function isConcurrencyAbort(error: unknown): boolean {
  if (prismaCode(error) === 'P2034') return true;
  const meta = typeof error === 'object' && error !== null ? (error as { meta?: { code?: unknown } }).meta : undefined;
  if (prismaCode(error) === 'P2010' && (meta?.code === '40001' || meta?.code === '40P01')) return true;
  return error instanceof Error && /code: ["`]?(?:40001|40P01)\b/i.test(error.message);
}
/** The database refused a state change (e.g. rbac_employee_guard: INACTIVE while roles/grants are active). */
const isCheckViolation = (error: unknown) =>
  (prismaCode(error) === 'P2010' && (error as { meta?: { code?: unknown } }).meta?.code === '23514') ||
  (error instanceof Error && /code: ["`]?23514\b|check_violation|revoke every active role/i.test(error.message));

export type Command = { actorId: string; ipAddress: string | null };
/** The record-level decision for the locked target: 'allow', 'forbidden' (403) or 'not_found' (404). */
export type TargetCheck = (target: LockedEmployee) => 'allow' | 'forbidden' | 'not_found';

type Outcome<C extends string> = { ok: true; employee: DetailRow; changed: boolean } | { ok: false; code: C };
const out = <C extends string>(code: C) => ({ ok: false as const, code });
const reread = (tx: EmployeeTx, id: string) => tx.employee.findUniqueOrThrow({ where: { id }, select: DETAIL_SELECT });
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------- transfer ----------

export type TransferCommand = Command & { employeeId: string; destinationId: string; reason: string; check: TargetCheck };
export type TransferOutcome = Outcome<'NOT_FOUND' | 'FORBIDDEN' | 'DESTINATION_NOT_FOUND' | 'DESTINATION_INACTIVE' | 'CONFLICT'>;

/**
 * Moves the employee to an existing, ACTIVE destination department. Locks source, destination and every department the
 * employee heads (sorted), then the employee; aborts with CONFLICT if anything moved between the first read and the
 * locks. Clears the employee's head assignments elsewhere (never assigns the destination head). One transaction.
 */
export async function transferEmployee(db: EmployeeDb, command: TransferCommand): Promise<TransferOutcome> {
  return db.$transaction(async (tx) => {
    const first = await preRead(tx, command.employeeId);
    if (!first) return out('NOT_FOUND');
    const departments = await lockDepartments(tx, [command.destinationId, ...(first.departmentId ? [first.departmentId] : []), ...first.headed]);
    const target = await lockEmployee(tx, command.employeeId);
    if (!target) return out('NOT_FOUND');
    const decision = command.check(target);
    if (decision !== 'allow') return out(decision === 'not_found' ? 'NOT_FOUND' : 'FORBIDDEN');
    if (target.departmentId !== first.departmentId || !sameSet(await headedDepartments(tx, target.id), first.headed)) return out('CONFLICT');
    const destination = departments.get(command.destinationId);
    if (!destination) return out('DESTINATION_NOT_FOUND');
    if (!destination.isActive) return out('DESTINATION_INACTIVE');
    if (target.departmentId === command.destinationId) return { ok: true as const, employee: await reread(tx, target.id), changed: false };

    await tx.employee.update({ where: { id: target.id }, data: { departmentId: command.destinationId }, select: { id: true } });
    await writeAudit(tx, {
      action: 'EMPLOYEE_TRANSFER', entity: 'Employee', entityId: target.id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { before: { departmentId: target.departmentId }, after: { departmentId: command.destinationId }, reason: command.reason },
    });
    // A head must be a member of the department it heads: clear every head assignment outside the destination.
    await clearHeads(tx, target.id, first.headed, 'EMPLOYEE_TRANSFER', command, command.destinationId);
    return { ok: true as const, employee: await reread(tx, target.id), changed: true };
  });
}

// ---------- deactivation ----------

export type LifecycleCommand = Command & { employeeId: string; reason: string; check: TargetCheck };
export type DeactivateOutcome = Outcome<'NOT_FOUND' | 'FORBIDDEN' | 'SELF' | 'HAS_ACTIVE_ACCESS' | 'CONFLICT'>;

/**
 * Sets status INACTIVE (never deletes; the Auth link and history stay). Refused while the employee holds any active role
 * or grant (the database rule rbac_employee_guard; combined revoke-and-deactivate is a pending decision). Clears every
 * department-head assignment of the employee in the same transaction. Already INACTIVE: no change, no audit.
 */
export async function deactivateEmployee(db: EmployeeDb, command: LifecycleCommand): Promise<DeactivateOutcome> {
  return db.$transaction(async (tx) => {
    const first = await preRead(tx, command.employeeId);
    if (!first) return out('NOT_FOUND');
    await lockDepartments(tx, [...(first.departmentId ? [first.departmentId] : []), ...first.headed]);
    const target = await lockEmployee(tx, command.employeeId);
    if (!target) return out('NOT_FOUND');
    const decision = command.check(target);
    if (decision !== 'allow') return out(decision === 'not_found' ? 'NOT_FOUND' : 'FORBIDDEN');
    if (target.id === command.actorId) return out('SELF');
    if (target.departmentId !== first.departmentId || !sameSet(await headedDepartments(tx, target.id), first.headed)) return out('CONFLICT');
    if (target.status === 'INACTIVE') return { ok: true as const, employee: await reread(tx, target.id), changed: false };

    const [access] = await tx.$queryRaw<{ active: boolean }[]>`
      /* employee:active-access */ SELECT (
        EXISTS (SELECT 1 FROM public."EmployeeRole" x WHERE x."employeeId" = ${target.id}::uuid AND x."revokedAt" IS NULL)
        OR EXISTS (SELECT 1 FROM public."EmployeePermissionGrant" x WHERE x."employeeId" = ${target.id}::uuid AND x."revokedAt" IS NULL)
        OR EXISTS (SELECT 1 FROM public."EmployeeBundleGrant" x WHERE x."employeeId" = ${target.id}::uuid AND x."revokedAt" IS NULL)
        OR EXISTS (SELECT 1 FROM public."DepartmentAccessGrant" x WHERE x."employeeId" = ${target.id}::uuid AND x."revokedAt" IS NULL)
      ) AS active`;
    if (access?.active) return out('HAS_ACTIVE_ACCESS');

    await tx.employee.update({ where: { id: target.id }, data: { status: 'INACTIVE' }, select: { id: true } });
    await writeAudit(tx, {
      action: 'EMPLOYEE_DEACTIVATE', entity: 'Employee', entityId: target.id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { before: { status: target.status }, after: { status: 'INACTIVE' }, reason: command.reason },
    });
    // A head must be ACTIVE (8.1f): clear every head assignment of this employee. No replacement is appointed.
    await clearHeads(tx, target.id, first.headed, 'EMPLOYEE_DEACTIVATE', command);
    return { ok: true as const, employee: await reread(tx, target.id), changed: true };
  });
}

// ---------- reactivation ----------

export type ReactivateOutcome = Outcome<'NOT_FOUND' | 'FORBIDDEN' | 'INVALID_TRANSITION' | 'DEPARTMENT_INACTIVE' | 'CONFLICT'>;

/**
 * INACTIVE -> ACTIVE only (ON_LEAVE is not a deactivated state). Refused into an inactive department (8.1f: an inactive
 * department has no ACTIVE employees). Restores nothing else: no head, grants, roles, reporting lines or Auth link.
 */
export async function reactivateEmployee(db: EmployeeDb, command: LifecycleCommand): Promise<ReactivateOutcome> {
  return db.$transaction(async (tx) => {
    const first = await preRead(tx, command.employeeId);
    if (!first) return out('NOT_FOUND');
    const departments = await lockDepartments(tx, first.departmentId ? [first.departmentId] : []);
    const target = await lockEmployee(tx, command.employeeId);
    if (!target) return out('NOT_FOUND');
    const decision = command.check(target);
    if (decision !== 'allow') return out(decision === 'not_found' ? 'NOT_FOUND' : 'FORBIDDEN');
    if (target.departmentId !== first.departmentId) return out('CONFLICT');
    if (target.status === 'ACTIVE') return { ok: true as const, employee: await reread(tx, target.id), changed: false };
    if (target.status !== 'INACTIVE') return out('INVALID_TRANSITION');
    const department = target.departmentId ? departments.get(target.departmentId) : null;
    if (department && !department.isActive) return out('DEPARTMENT_INACTIVE');

    await tx.employee.update({ where: { id: target.id }, data: { status: 'ACTIVE' }, select: { id: true } });
    await writeAudit(tx, {
      action: 'EMPLOYEE_REACTIVATE', entity: 'Employee', entityId: target.id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { before: { status: target.status }, after: { status: 'ACTIVE' }, reason: command.reason },
    });
    return { ok: true as const, employee: await reread(tx, target.id), changed: true };
  });
}

// ---------- profile update (8.1i) ----------

/** The ONLY fields an administrator may change through PATCH /api/employees/[id] (approved 8.1i). */
export const PROFILE_FIELDS = ['name', 'designation', 'phone', 'avatarUrl', 'joiningDate'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfilePatch = Partial<{ name: string; designation: string; phone: string | null; avatarUrl: string | null; joiningDate: Date }>;
export const PROFILE_LIMITS = { name: 120, designation: 120, avatarUrl: 1024, minYear: 1950, maxYear: 2100 } as const;

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const PHONE = /^\+?[0-9][0-9 ()-]{5,22}[0-9]$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validates the picked body field by field. Every failure is reported; nothing is coerced silently except trimming. */
export function validateProfile(data: Record<string, unknown>): { ok: true; patch: ProfilePatch } | { ok: false; fields: Record<string, string> } {
  const patch: ProfilePatch = {};
  const errors: Record<string, string> = {};
  const text = (key: 'name' | 'designation', max: number) => {
    const v = data[key];
    if (typeof v !== 'string' || !v.trim() || v.trim().length > max || CONTROL_CHARS.test(v)) errors[key] = `${key} must be a non-empty string of at most ${max} characters.`;
    else patch[key] = v.trim();
  };
  if ('name' in data) text('name', PROFILE_LIMITS.name);
  if ('designation' in data) text('designation', PROFILE_LIMITS.designation);
  if ('phone' in data) {
    const v = data.phone;
    if (v === null) patch.phone = null;
    else if (typeof v === 'string' && PHONE.test(v.trim())) patch.phone = v.trim();
    else errors.phone = 'phone must be null or a phone number of 7-25 characters (digits, spaces, ()-, optional leading +).';
  }
  if ('avatarUrl' in data) {
    const v = data.avatarUrl;
    let ok = v === null;
    if (typeof v === 'string' && v.length <= PROFILE_LIMITS.avatarUrl && !CONTROL_CHARS.test(v) && !/\s/.test(v)) {
      try {
        const url = new URL(v);
        ok = url.protocol === 'https:' && !url.username && !url.password && url.hostname.length > 0;
      } catch {
        ok = false;
      }
    }
    if (ok) patch.avatarUrl = v as string | null;
    else errors.avatarUrl = `avatarUrl must be null or an https URL of at most ${PROFILE_LIMITS.avatarUrl} characters.`;
  }
  if ('joiningDate' in data) {
    const m = typeof data.joiningDate === 'string' ? DATE_ONLY.exec(data.joiningDate) : null;
    const date = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
    const real = !!date && !!m && date.getUTCFullYear() === Number(m[1]) && date.getUTCMonth() === Number(m[2]) - 1 && date.getUTCDate() === Number(m[3]);
    if (!real || Number(m![1]) < PROFILE_LIMITS.minYear || Number(m![1]) > PROFILE_LIMITS.maxYear) {
      errors.joiningDate = `joiningDate must be a real calendar date YYYY-MM-DD between ${PROFILE_LIMITS.minYear} and ${PROFILE_LIMITS.maxYear}.`;
    } else patch.joiningDate = date!;
  }
  return Object.keys(errors).length ? { ok: false, fields: errors } : { ok: true, patch };
}

export type ProfileCommand = Command & { employeeId: string; patch: ProfilePatch; check: TargetCheck };
export type ProfileOutcome = Outcome<'NOT_FOUND' | 'FORBIDDEN'>;

const sameValue = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
const auditValue = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

/**
 * Changes only the approved profile fields. Locks the employee row, applies the record-level rules on the locked row,
 * compares with the current values and writes only what changed, with one EMPLOYEE_PROFILE_UPDATE audit row listing
 * exactly the changed fields (before/after). No change: nothing written, no audit.
 */
export async function updateEmployeeProfile(db: EmployeeDb, command: ProfileCommand): Promise<ProfileOutcome> {
  return db.$transaction(async (tx) => {
    const target = await lockEmployee(tx, command.employeeId);
    if (!target) return out('NOT_FOUND');
    const decision = command.check(target);
    if (decision !== 'allow') return out(decision === 'not_found' ? 'NOT_FOUND' : 'FORBIDDEN');
    const current = await tx.employee.findUniqueOrThrow({
      where: { id: target.id },
      select: { name: true, designation: true, phone: true, avatarUrl: true, joiningDate: true },
    });
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const data: ProfilePatch = {};
    for (const key of PROFILE_FIELDS) {
      if (!(key in command.patch)) continue;
      const next = command.patch[key];
      if (sameValue(current[key], next)) continue;
      (data as Record<string, unknown>)[key] = next;
      before[key] = auditValue(current[key]);
      after[key] = auditValue(next);
    }
    if (Object.keys(data).length === 0) return { ok: true as const, employee: await reread(tx, target.id), changed: false };

    await tx.employee.update({ where: { id: target.id }, data, select: { id: true } });
    await writeAudit(tx, {
      action: 'EMPLOYEE_PROFILE_UPDATE', entity: 'Employee', entityId: target.id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { fields: Object.keys(data).sort(), before, after },
    });
    return { ok: true as const, employee: await reread(tx, target.id), changed: true };
  });
}

// ---------- HTTP ----------

export interface EmployeeAuthorityDeps {
  /** 7C: the verified actor, who must hold employees.manage (requirePermission). */
  authorize: () => Promise<ContextResult>;
}

type Authority = { ok: true; ctx: ActorContext } | { ok: false; response: NextResponse };

async function checkAuthority(request: Request, employeeId: string, deps: EmployeeAuthorityDeps): Promise<Authority> {
  if (!isSameOriginRequest(request)) return { ok: false, response: fail(403, EMPLOYEE_MUTATION_ERRORS.origin) };
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return { ok: false, response: fail(503, AUTH_ERRORS.unavailable) };
  }
  if (!auth.ok) return { ok: false, response: fail(auth.status, auth.error) };
  if (!hasPermission(auth.ctx, EMPLOYEE_MANAGE_PERMISSION)) return { ok: false, response: fail(403, AUTHZ_ERRORS.forbidden) };
  if (!isUuid(employeeId)) return { ok: false, response: fail(404, EMPLOYEE_MUTATION_ERRORS.employeeNotFound) };
  return { ok: true, ctx: auth.ctx };
}

/** employees.manage over THIS employee (and its department), plus the Founder-record rule; evaluated on the locked row. */
export function targetCheck(ctx: ActorContext, mutation: EmployeeMutation): TargetCheck {
  return (target) => {
    const decision = canAccessRecord(
      ctx,
      EMPLOYEE_MANAGE_PERMISSION,
      { employeeIds: [target.id], departmentIds: target.departmentId ? [target.departmentId] : [], isFounderRecord: target.isFounder },
      'write',
    );
    if (decision !== 'allow') return decision;
    return assertCanMutateEmployee(ctx, { id: target.id, isFounder: target.isFounder }, mutation).ok ? 'allow' : 'forbidden';
  };
}

type Raw = { ok: true; raw: string } | { ok: false; response: NextResponse };
export async function readRaw(request: Request): Promise<Raw> {
  if (Number(request.headers.get('content-length') ?? '0') > EMPLOYEE_MUTATION_LIMITS.maxBodyBytes) return { ok: false, response: fail(413, EMPLOYEE_MUTATION_ERRORS.tooLarge) };
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: fail(400, EMPLOYEE_MUTATION_ERRORS.invalidBody) };
  }
  if (raw.length > EMPLOYEE_MUTATION_LIMITS.maxBodyBytes) return { ok: false, response: fail(413, EMPLOYEE_MUTATION_ERRORS.tooLarge) };
  return { ok: true, raw };
}

export function parseJsonObject(raw: string, request: Request): { ok: true; body: unknown } | { ok: false; response: NextResponse } {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return { ok: false, response: fail(415, EMPLOYEE_MUTATION_ERRORS.contentType) };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, response: fail(400, EMPLOYEE_MUTATION_ERRORS.invalidBody) };
  }
}

/** Lifecycle actions require an explicit reason. */
async function readReason(request: Request): Promise<{ reason: string } | NextResponse> {
  const r = await readRaw(request);
  if (!r.ok) return r.response;
  if (r.raw.trim() === '') return fail(400, EMPLOYEE_MUTATION_ERRORS.reasonRequired);
  const parsed = parseJsonObject(r.raw, request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return fail(400, EMPLOYEE_MUTATION_ERRORS.invalidBody);
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'reason') return json({ error: EMPLOYEE_MUTATION_ERRORS.invalidFields }, 400, { fields: keys.sort() });
  const reason = (body as { reason?: unknown }).reason;
  if (typeof reason !== 'string' || reason.trim().length < REASON_LIMITS.min || reason.trim().length > REASON_LIMITS.max) return fail(400, EMPLOYEE_MUTATION_ERRORS.reasonRequired);
  return { reason: reason.trim() };
}

export function respond(ctx: ActorContext, row: DetailRow) {
  return json(toDetailEntry(row, canSeeEmail(ctx, row), visibleManager(ctx, row.reportingManager)), 200);
}

export function failure(error: unknown) {
  if (isConcurrencyAbort(error)) return fail(409, EMPLOYEE_MUTATION_ERRORS.conflict);
  return fail(503, EMPLOYEE_MUTATION_ERRORS.unavailable);
}

export interface TransferDeps extends EmployeeAuthorityDeps {
  transfer: (command: TransferCommand) => Promise<TransferOutcome>;
}

/** PATCH /api/employees/[id]/department — body { departmentId: uuid, reason: string }. */
export async function handleTransferEmployee(request: Request, employeeId: string, deps: TransferDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, employeeId, deps);
  if (!authority.ok) return authority.response;
  const { ctx } = authority;
  const r = await readRaw(request);
  if (!r.ok) return r.response;
  const parsed = parseJsonObject(r.raw, request);
  if (!parsed.ok) return parsed.response;
  const picked = pickWritable(parsed.body, [...TRANSFER_FIELDS, 'reason']);
  if (!picked.ok) {
    return picked.fields ? json({ error: EMPLOYEE_MUTATION_ERRORS.invalidFields }, 400, { fields: picked.fields }) : fail(400, EMPLOYEE_MUTATION_ERRORS.invalidBody);
  }
  const destinationId = picked.data.departmentId;
  if (!isUuid(destinationId)) {
    return json({ error: EMPLOYEE_MUTATION_ERRORS.invalid }, 400, { fields: { departmentId: 'departmentId is required and must be a department UUID.' } });
  }
  const reason = picked.data.reason;
  if (typeof reason !== 'string' || reason.trim().length < REASON_LIMITS.min || reason.trim().length > REASON_LIMITS.max) return fail(400, EMPLOYEE_MUTATION_ERRORS.reasonRequired);
  // Authority over the destination is decided from the actor's own grants (no database read): a department-scoped
  // employees.manage grant can never move someone into a department outside it.
  if (canAccessRecord(ctx, EMPLOYEE_MANAGE_PERMISSION, { employeeIds: [], departmentIds: [destinationId] }) !== 'allow') {
    return fail(403, EMPLOYEE_MUTATION_ERRORS.destinationForbidden);
  }
  try {
    const o = await deps.transfer({ employeeId, destinationId, reason: reason.trim(), check: targetCheck(ctx, 'transfer'), actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (o.ok) return respond(ctx, o.employee);
    switch (o.code) {
      case 'NOT_FOUND': return fail(404, EMPLOYEE_MUTATION_ERRORS.employeeNotFound);
      case 'FORBIDDEN': return fail(403, AUTHZ_ERRORS.forbidden);
      case 'DESTINATION_NOT_FOUND': return fail(404, EMPLOYEE_MUTATION_ERRORS.departmentNotFound);
      case 'DESTINATION_INACTIVE': return fail(409, EMPLOYEE_MUTATION_ERRORS.destinationInactive);
      default: return fail(409, EMPLOYEE_MUTATION_ERRORS.conflict);
    }
  } catch (error) {
    return failure(error);
  }
}

export interface DeactivateDeps extends EmployeeAuthorityDeps {
  deactivate: (command: LifecycleCommand) => Promise<DeactivateOutcome>;
}

/** POST /api/employees/[id]/deactivate */
export async function handleDeactivateEmployee(request: Request, employeeId: string, deps: DeactivateDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, employeeId, deps);
  if (!authority.ok) return authority.response;
  const parsedReason = await readReason(request);
  if (parsedReason instanceof NextResponse) return parsedReason;
  const { ctx } = authority;
  try {
    const o = await deps.deactivate({ employeeId, ...parsedReason, check: targetCheck(ctx, 'deactivate'), actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (o.ok) return respond(ctx, o.employee);
    switch (o.code) {
      case 'NOT_FOUND': return fail(404, EMPLOYEE_MUTATION_ERRORS.employeeNotFound);
      case 'FORBIDDEN': return fail(403, AUTHZ_ERRORS.forbidden);
      case 'SELF': return fail(409, EMPLOYEE_MUTATION_ERRORS.selfDeactivation);
      case 'HAS_ACTIVE_ACCESS': return fail(409, EMPLOYEE_MUTATION_ERRORS.hasActiveAccess);
      default: return fail(409, EMPLOYEE_MUTATION_ERRORS.conflict);
    }
  } catch (error) {
    // The database guard is the last line: a role granted concurrently still blocks deactivation (409, nothing written).
    if (isCheckViolation(error)) return fail(409, EMPLOYEE_MUTATION_ERRORS.hasActiveAccess);
    return failure(error);
  }
}

export interface ProfileDeps extends EmployeeAuthorityDeps {
  update: (command: ProfileCommand) => Promise<ProfileOutcome>;
}

/** PATCH /api/employees/[id] — body: a non-empty subset of PROFILE_FIELDS. Any other key is a 400 naming it. */
export async function handleUpdateEmployeeProfile(request: Request, employeeId: string, deps: ProfileDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, employeeId, deps);
  if (!authority.ok) return authority.response;
  const { ctx } = authority;
  const r = await readRaw(request);
  if (!r.ok) return r.response;
  const parsed = parseJsonObject(r.raw, request);
  if (!parsed.ok) return parsed.response;
  const picked = pickWritable(parsed.body, PROFILE_FIELDS);
  if (!picked.ok) {
    return picked.fields ? json({ error: EMPLOYEE_MUTATION_ERRORS.invalidFields }, 400, { fields: picked.fields }) : fail(400, EMPLOYEE_MUTATION_ERRORS.invalidBody);
  }
  if (Object.keys(picked.data).length === 0) return fail(400, EMPLOYEE_MUTATION_ERRORS.emptyProfile);
  const valid = validateProfile(picked.data);
  if (!valid.ok) return json({ error: EMPLOYEE_MUTATION_ERRORS.invalid }, 400, { fields: valid.fields });
  try {
    const o = await deps.update({ employeeId, patch: valid.patch, check: targetCheck(ctx, 'profile_update'), actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (o.ok) return respond(ctx, o.employee);
    return o.code === 'NOT_FOUND' ? fail(404, EMPLOYEE_MUTATION_ERRORS.employeeNotFound) : fail(403, AUTHZ_ERRORS.forbidden);
  } catch (error) {
    return failure(error);
  }
}

export interface ReactivateDeps extends EmployeeAuthorityDeps {
  reactivate: (command: LifecycleCommand) => Promise<ReactivateOutcome>;
}

/** POST /api/employees/[id]/reactivate */
export async function handleReactivateEmployee(request: Request, employeeId: string, deps: ReactivateDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, employeeId, deps);
  if (!authority.ok) return authority.response;
  const parsedReason = await readReason(request);
  if (parsedReason instanceof NextResponse) return parsedReason;
  const { ctx } = authority;
  try {
    const o = await deps.reactivate({ employeeId, ...parsedReason, check: targetCheck(ctx, 'reactivate'), actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (o.ok) return respond(ctx, o.employee);
    switch (o.code) {
      case 'NOT_FOUND': return fail(404, EMPLOYEE_MUTATION_ERRORS.employeeNotFound);
      case 'FORBIDDEN': return fail(403, AUTHZ_ERRORS.forbidden);
      case 'INVALID_TRANSITION': return fail(409, EMPLOYEE_MUTATION_ERRORS.invalidTransition);
      case 'DEPARTMENT_INACTIVE': return fail(409, EMPLOYEE_MUTATION_ERRORS.departmentInactive);
      default: return fail(409, EMPLOYEE_MUTATION_ERRORS.conflict);
    }
  } catch (error) {
    return failure(error);
  }
}
