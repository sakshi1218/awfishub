// Milestone 8.1j: reporting-line management on the 7C authorization core.
//   PATCH /api/employees/[id]/reporting   body: a non-empty subset of { reportingManagerId, reportingDirectorId },
//                                         each an employee UUID or null (null clears that line). Omitted = unchanged.
//
// Authorization: hierarchy.manage held at ORG (role, explicit grant or bundle). employees.manage, hierarchy.view and
// department grants never authorize this. Founder-record protection: assertCanMutateEmployee(..., 'change_reporting').
//
// Validation, all against locked rows inside ONE transaction (READ COMMITTED, the Prisma/PostgreSQL default: no
// Serializable isolation is requested; safety comes from row locks):
//   1. target row FOR UPDATE (rbac_is_founder evaluated on it);
//   2. every proposed reporting employee row FOR SHARE, in ascending id order: must exist and be ACTIVE;
//   3. its active RBAC role row FOR SHARE (MANAGER for reportingManagerId, DIRECTOR for reportingDirectorId; legacy
//      Employee.role is never read): a concurrent revocation waits for this transaction or is seen;
//   4. self-reporting refused; for every CHANGED non-null line, the ancestors of the proposed employee are walked through
//      both reporting edges, level by level (each level locked FOR SHARE in ascending id order), at most 32 levels. Reaching
//      the target is a cycle; a chain still open after 32 levels (too deep, or a pre-existing cycle above) is refused.
//      Pre-existing data elsewhere is never repaired.
// Every row a decision depends on stays locked until commit, so a concurrent reporting change on any of those rows waits
// (and then sees the committed value) or deadlocks; PostgreSQL aborts one side of a deadlock (40P01) and we answer 409.
import { NextResponse } from 'next/server';
import { AUTH_ERRORS } from './auth-core';
import { AUTHZ_ERRORS, assertCanMutateEmployee, holdsAtOrg, type ActorContext, type ContextResult } from './authz-core';
import { getClientIp } from './account-link-handlers';
import { isUuid } from './ids';
import { DETAIL_SELECT } from './employee-detail';
import { NO_STORE_HEADERS, isSameOriginRequest } from './request-security';
import {
  failure,
  parseJsonObject,
  readRaw,
  respond,
  writeAudit,
  type Command,
  type EmployeeDb,
  type EmployeeTx,
} from './employee-mutations';
import type { DetailRow } from './employee-detail';

export const HIERARCHY_MANAGE_PERMISSION = 'hierarchy.manage';
export const REPORTING_FIELDS = ['reportingManagerId', 'reportingDirectorId'] as const;
export type ReportingField = (typeof REPORTING_FIELDS)[number];
/** The RBAC role the proposed employee must actively hold for each line (approved 8.1j). */
export const REPORTING_ROLE: Record<ReportingField, 'MANAGER' | 'DIRECTOR'> = { reportingManagerId: 'MANAGER', reportingDirectorId: 'DIRECTOR' };
export const REPORTING_MAX_DEPTH = 32;

export const REPORTING_ERRORS = {
  origin: 'Invalid request origin.',
  invalidBody: 'The request body must be a JSON object.',
  invalidFields: 'The request contains fields that cannot be set here.',
  empty: 'Provide reportingManagerId and/or reportingDirectorId (an employee UUID, or null to clear).',
  invalid: 'The request is invalid.',
  employeeNotFound: 'Employee not found.',
  self: 'An employee cannot report to themselves.',
  reportingNotFound: 'The proposed reporting employee does not exist.',
  reportingInactive: 'The proposed reporting employee is not active.',
  reportingRole: 'The proposed reporting employee does not hold the required active role.',
  cycle: 'This change would create a reporting cycle.',
  tooDeep: `The reporting chain above the proposed employee exceeds ${REPORTING_MAX_DEPTH} levels or is not well-formed.`,
  conflict: 'The request conflicted with a concurrent change. Please retry.',
} as const;

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
const fail = (status: number, error: string, fields?: unknown) => json(fields === undefined ? { error } : { error, fields }, status);

// ---------- request contract ----------

export type ReportingPatch = Partial<Record<ReportingField, string | null>>;

/** Strict body: only the two fields, at least one, each a UUID or null. Every offending key is named. */
export function parseReportingBody(body: unknown):
  | { ok: true; patch: ReportingPatch }
  | { ok: false; status: 400; error: string; fields?: unknown } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400, error: REPORTING_ERRORS.invalidBody };
  const keys = Object.keys(body);
  const unknown = keys.filter((k) => !(REPORTING_FIELDS as readonly string[]).includes(k)).sort();
  if (unknown.length) return { ok: false, status: 400, error: REPORTING_ERRORS.invalidFields, fields: unknown };
  if (keys.length === 0) return { ok: false, status: 400, error: REPORTING_ERRORS.empty };
  const patch: ReportingPatch = {};
  const errors: Record<string, string> = {};
  for (const key of keys as ReportingField[]) {
    const v = (body as Record<string, unknown>)[key];
    if (v === null || isUuid(v)) patch[key] = v as string | null;
    else errors[key] = `${key} must be an employee UUID or null.`;
  }
  return Object.keys(errors).length ? { ok: false, status: 400, error: REPORTING_ERRORS.invalid, fields: errors } : { ok: true, patch };
}

// ---------- persistence ----------

type TargetRow = { id: string; status: string; isFounder: boolean; reportingManagerId: string | null; reportingDirectorId: string | null };
type Edge = { id: string; reportingManagerId: string | null; reportingDirectorId: string | null };

export type ReportingCommand = Command & {
  employeeId: string;
  patch: ReportingPatch;
  /** Record-level rule on the locked target (Founder protection). */
  check: (target: { id: string; isFounder: boolean }) => boolean;
};
type Failure = 'NOT_FOUND' | 'FORBIDDEN' | 'SELF' | 'REPORTING_NOT_FOUND' | 'REPORTING_INACTIVE' | 'REPORTING_ROLE' | 'CYCLE' | 'TOO_DEEP';
export type ReportingOutcome = { ok: true; employee: DetailRow; changed: boolean } | { ok: false; code: Failure; field?: ReportingField };

const sorted = (ids: Iterable<string>) => Array.from(new Set(ids)).sort();

async function lockTarget(tx: EmployeeTx, id: string): Promise<TargetRow | null> {
  const rows = await tx.$queryRaw<TargetRow[]>`
    /* reporting:target-lock */ SELECT e."id"::text AS id, e."status" AS status, public.rbac_is_founder(e."id") AS "isFounder",
           e."reportingManagerId"::text AS "reportingManagerId", e."reportingDirectorId"::text AS "reportingDirectorId"
    FROM public."Employee" e WHERE e."id" = ${id}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

async function lockCandidates(tx: EmployeeTx, ids: string[]): Promise<Map<string, { id: string; status: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    /* reporting:candidate-lock */ SELECT e."id"::text AS id, e."status" AS status
    FROM public."Employee" e WHERE e."id" = ANY(${ids}::uuid[]) ORDER BY e."id" FOR SHARE`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** True if the employee actively holds the RBAC role; the assignment row stays locked (a revocation must wait). */
async function holdsActiveRole(tx: EmployeeTx, employeeId: string, role: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    /* reporting:role-lock */ SELECT er."id"::text AS id
    FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
    WHERE er."employeeId" = ${employeeId}::uuid AND r."code" = ${role} AND r."isActive"
      AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")
    ORDER BY er."id" FOR SHARE OF er`;
  return rows.length > 0;
}

async function lockLevel(tx: EmployeeTx, ids: string[]): Promise<Edge[]> {
  return tx.$queryRaw<Edge[]>`
    /* reporting:ancestor-lock */ SELECT e."id"::text AS id, e."reportingManagerId"::text AS "reportingManagerId",
           e."reportingDirectorId"::text AS "reportingDirectorId"
    FROM public."Employee" e WHERE e."id" = ANY(${ids}::uuid[]) ORDER BY e."id" FOR SHARE`;
}

/**
 * Walks every ancestor of `start` through both reporting edges, one level per statement, locking each level. Level 1 is
 * `start` itself. CYCLE if the target is reached; TOO_DEEP if the chain is still open after REPORTING_MAX_DEPTH levels
 * (which includes any pre-existing cycle above `start`).
 */
async function walkAncestors(tx: EmployeeTx, targetId: string, start: string): Promise<'ok' | 'CYCLE' | 'TOO_DEEP'> {
  let level = [start];
  for (let depth = 1; level.length > 0; depth++) {
    if (level.includes(targetId)) return 'CYCLE';
    if (depth > REPORTING_MAX_DEPTH) return 'TOO_DEEP';
    const rows = await lockLevel(tx, sorted(level));
    level = sorted(rows.flatMap((r) => [r.reportingManagerId, r.reportingDirectorId]).filter((x): x is string => !!x));
  }
  return 'ok';
}

export async function updateReportingLine(db: EmployeeDb, command: ReportingCommand): Promise<ReportingOutcome> {
  return db.$transaction(async (tx) => {
    const target = await lockTarget(tx, command.employeeId);
    if (!target) return { ok: false as const, code: 'NOT_FOUND' as const };
    if (!command.check({ id: target.id, isFounder: target.isFounder })) return { ok: false as const, code: 'FORBIDDEN' as const };

    const changed = REPORTING_FIELDS.filter((f) => f in command.patch && command.patch[f] !== target[f]);
    if (changed.length === 0) return { ok: true as const, employee: await reread(tx, target.id), changed: false };

    for (const f of changed) if (command.patch[f] === target.id) return { ok: false as const, code: 'SELF' as const, field: f };

    const proposed = changed.filter((f) => command.patch[f] !== null);
    const candidates = await lockCandidates(tx, sorted(proposed.map((f) => command.patch[f] as string)));
    for (const f of proposed) {
      const c = candidates.get(command.patch[f] as string);
      if (!c) return { ok: false as const, code: 'REPORTING_NOT_FOUND' as const, field: f };
      if (c.status !== 'ACTIVE') return { ok: false as const, code: 'REPORTING_INACTIVE' as const, field: f };
    }
    for (const f of proposed) {
      if (!(await holdsActiveRole(tx, command.patch[f] as string, REPORTING_ROLE[f]))) return { ok: false as const, code: 'REPORTING_ROLE' as const, field: f };
    }
    for (const f of proposed) {
      const walked = await walkAncestors(tx, target.id, command.patch[f] as string);
      if (walked !== 'ok') return { ok: false as const, code: walked, field: f };
    }

    const data: ReportingPatch = {};
    const before: ReportingPatch = {};
    for (const f of changed) {
      data[f] = command.patch[f];
      before[f] = target[f];
    }
    await tx.employee.update({ where: { id: target.id }, data, select: { id: true } });
    await writeAudit(tx, {
      action: 'EMPLOYEE_REPORTING_UPDATE', entity: 'Employee', entityId: target.id, actorId: command.actorId, ipAddress: command.ipAddress,
      details: { fields: [...changed].sort(), before, after: data },
    });
    return { ok: true as const, employee: await reread(tx, target.id), changed: true };
  });
}

const reread = (tx: EmployeeTx, id: string) => tx.employee.findUniqueOrThrow({ where: { id }, select: DETAIL_SELECT });

// ---------- HTTP ----------

export interface ReportingDeps {
  /** 7C: the verified actor, who must hold hierarchy.manage (requirePermission). ORG scope is re-checked here. */
  authorize: () => Promise<ContextResult>;
  update: (command: ReportingCommand) => Promise<ReportingOutcome>;
}

/** Founder-record protection on the locked target (only a Founder changes the Founder's reporting line). */
export const reportingTargetCheck = (ctx: ActorContext) => (target: { id: string; isFounder: boolean }) =>
  assertCanMutateEmployee(ctx, target, 'change_reporting').ok;

/** PATCH /api/employees/[id]/reporting */
export async function handleUpdateReportingLine(request: Request, employeeId: string, deps: ReportingDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return fail(403, REPORTING_ERRORS.origin);
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return fail(503, AUTH_ERRORS.unavailable);
  }
  if (!auth.ok) return fail(auth.status, auth.error);
  const { ctx } = auth;
  // ORG only: a department grant or any narrower scope never manages reporting lines.
  if (!holdsAtOrg(ctx, HIERARCHY_MANAGE_PERMISSION)) return fail(403, AUTHZ_ERRORS.forbidden);
  if (!isUuid(employeeId)) return fail(404, REPORTING_ERRORS.employeeNotFound);

  const r = await readRaw(request);
  if (!r.ok) return r.response;
  const parsed = parseJsonObject(r.raw, request);
  if (!parsed.ok) return parsed.response;
  const body = parseReportingBody(parsed.body);
  if (!body.ok) return fail(body.status, body.error, body.fields);

  try {
    const o = await deps.update({ employeeId, patch: body.patch, check: reportingTargetCheck(ctx), actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (o.ok) return respond(ctx, o.employee);
    const field = o.field ? [o.field] : undefined;
    switch (o.code) {
      case 'NOT_FOUND': return fail(404, REPORTING_ERRORS.employeeNotFound);
      case 'FORBIDDEN': return fail(403, AUTHZ_ERRORS.forbidden);
      case 'SELF': return fail(400, REPORTING_ERRORS.self, field);
      case 'REPORTING_NOT_FOUND': return fail(404, REPORTING_ERRORS.reportingNotFound, field);
      case 'REPORTING_INACTIVE': return fail(409, REPORTING_ERRORS.reportingInactive, field);
      case 'REPORTING_ROLE': return fail(409, REPORTING_ERRORS.reportingRole, field);
      case 'CYCLE': return fail(409, REPORTING_ERRORS.cycle, field);
      default: return fail(409, REPORTING_ERRORS.tooDeep, field);
    }
  } catch (error) {
    return failure(error);
  }
}
