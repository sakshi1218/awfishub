// Milestone 8.1f: department mutations on the 7C authorization core.
//   8.1f-1  POST  /api/departments              create            (name, code, description)
//   8.1f-2  PATCH /api/departments/[id]         edit metadata     (name, description)
//   8.1f-3  PATCH /api/departments/[id]/head    assign/clear head (headOfDepartmentId: uuid | null)
//   8.1f-4  PATCH /api/departments/[id]/status  (de)activate      (isActive: boolean)
//
// Every mutation: same-origin -> verified actor holding departments.manage AT ORG -> route id -> body -> validation ->
// ONE transaction (row-locked, re-checked) that writes the change and its audit row. Nothing touches the database before
// authorization succeeds; a rejected or failed request writes neither the change nor an audit row. Each operation accepts
// only its own fields (everything else is a 400, never ignored), and responses are an explicit allowlist in which the head
// appears only when the actor may independently see that employee (employees.view).
//
// Deliberately NOT done here (approved for 8.1g/8.1h): employee transfers, employee deactivation, and any automatic
// clearing or reassignment of a head that has become stale through such changes.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { AUTHZ_ERRORS, canAccessRecord, holdsAtOrg, pickWritable, type ActorContext, type ContextResult } from './authz-core';
import { getClientIp } from './account-link-handlers';
import { isUuid } from './ids';
import { visibleManager } from './employee-directory';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';

export const DEPARTMENT_MANAGE_PERMISSION = 'departments.manage';
export const EMPLOYEE_VIEW_PERMISSION = 'employees.view';
export const CREATE_FIELDS = ['name', 'code', 'description'] as const;
export const METADATA_FIELDS = ['name', 'description'] as const;
export const HEAD_FIELDS = ['headOfDepartmentId'] as const;
export const STATUS_FIELDS = ['isActive'] as const;
export const DEPARTMENT_LIMITS = { maxBodyBytes: 4096, nameMax: 100, codeMin: 2, codeMax: 32, descriptionMax: 500 } as const;
/** Existing codes (SALES_BD, HR_ADMIN, TECH_DEV, OPS ...) are upper-case letters, digits and underscores. */
export const DEPARTMENT_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,31}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

export const DEPARTMENT_MUTATION_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidBody: 'The request body must be a JSON object.',
  invalidFields: 'The request contains fields that cannot be set here.',
  invalid: 'The request is invalid.',
  emptyPatch: 'The request does not change anything.',
  duplicate: 'A department with this name or code already exists.',
  duplicateName: 'A department with this name already exists.',
  departmentNotFound: 'Department not found.',
  employeeNotFound: 'Employee not found.',
  headIneligible: 'The employee must be active and a member of this department to be its head.',
  hasActiveMembers: 'The department still has active employees. Move them through employee management before deactivating it.',
  conflict: 'The request conflicted with a concurrent change. Please retry.',
  unavailable: 'Departments are temporarily unavailable.',
} as const;

const json = (body: unknown, status: number, extra?: Record<string, unknown>) =>
  NextResponse.json(extra ? { ...(body as object), ...extra } : body, { status, headers: NO_STORE_HEADERS });
const fail = (status: number, error: string) => json({ error }, status);

// ---------- authority (shared) ----------

export interface AuthorityDeps {
  /** 7C: the verified actor, who must hold departments.manage (requirePermission). */
  authorize: () => Promise<ContextResult>;
}

type Authority = { ok: true; ctx: ActorContext } | { ok: false; response: NextResponse };

/** Same-origin, then the verified actor, then departments.manage held AT ORG. No database work happens before this. */
async function checkAuthority(request: Request, deps: AuthorityDeps): Promise<Authority> {
  if (!isSameOriginRequest(request)) return { ok: false, response: fail(403, DEPARTMENT_MUTATION_ERRORS.origin) };
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return { ok: false, response: fail(503, AUTH_ERRORS.unavailable) };
  }
  if (!auth.ok) return { ok: false, response: fail(auth.status, auth.error) };
  // An organization-level act: OWN scope or a department grant is never treated as ORG.
  if (!holdsAtOrg(auth.ctx, DEPARTMENT_MANAGE_PERMISSION)) return { ok: false, response: fail(403, AUTHZ_ERRORS.forbidden) };
  return { ok: true, ctx: auth.ctx };
}

// ---------- body reading and validation (shared) ----------

type BodyResult = { ok: true; data: Record<string, unknown> } | { ok: false; response: NextResponse };

async function readFields(request: Request, allowlist: readonly string[]): Promise<BodyResult> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > DEPARTMENT_LIMITS.maxBodyBytes) return { ok: false, response: fail(413, DEPARTMENT_MUTATION_ERRORS.tooLarge) };
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: fail(400, DEPARTMENT_MUTATION_ERRORS.invalidBody) };
  }
  if (raw.length > DEPARTMENT_LIMITS.maxBodyBytes) return { ok: false, response: fail(413, DEPARTMENT_MUTATION_ERRORS.tooLarge) };
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { ok: false, response: fail(415, DEPARTMENT_MUTATION_ERRORS.contentType) };
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, response: fail(400, DEPARTMENT_MUTATION_ERRORS.invalidBody) };
  }
  const picked = pickWritable(body, allowlist);
  if (!picked.ok) {
    return {
      ok: false,
      response: picked.fields
        ? json({ error: DEPARTMENT_MUTATION_ERRORS.invalidFields }, 400, { fields: picked.fields })
        : fail(400, DEPARTMENT_MUTATION_ERRORS.invalidBody),
    };
  }
  return { ok: true, data: picked.data };
}

type FieldResult<T> = { ok: true; value: T } | { ok: false; message: string };

/** Required trimmed text (name, code): non-empty, bounded, no control characters. Never truncated or coerced. */
function requiredText(value: unknown, key: string, max: number): FieldResult<string> {
  if (typeof value !== 'string') return { ok: false, message: `${key} is required and must be a string.` };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: false, message: `${key} must not be empty.` };
  if (trimmed.length > max) return { ok: false, message: `${key} must be at most ${max} characters.` };
  if (CONTROL_CHARS.test(trimmed)) return { ok: false, message: `${key} must not contain control characters.` };
  return { ok: true, value: trimmed };
}

export const validateName = (value: unknown) => requiredText(value, 'name', DEPARTMENT_LIMITS.nameMax);

/** Optional description: string or null, trimmed; empty or whitespace-only is stored as no description (8.1f-1 rule). */
export function validateDescription(value: unknown): FieldResult<string | null> {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, message: 'description must be a string or null.' };
  const trimmed = value.trim();
  if (trimmed.length > DEPARTMENT_LIMITS.descriptionMax) return { ok: false, message: `description must be at most ${DEPARTMENT_LIMITS.descriptionMax} characters.` };
  if (CONTROL_CHARS.test(trimmed.replace(/[\n\r\t]/g, ' '))) return { ok: false, message: 'description must not contain control characters.' };
  return { ok: true, value: trimmed.length === 0 ? null : trimmed };
}

export type CreateInput = { name: string; code: string; description: string | null };
type Validation<T> = { ok: true; input: T } | { ok: false; fields: Record<string, string> };

/** 8.1f-1: name and code required; code upper-cased and pattern-checked; description optional. */
export function validateCreate(data: Record<string, unknown>): Validation<CreateInput> {
  const fields: Record<string, string> = {};
  const name = validateName(data.name);
  if (!name.ok) fields.name = name.message;
  const rawCode = requiredText(data.code, 'code', DEPARTMENT_LIMITS.codeMax);
  let code: string | null = null;
  if (!rawCode.ok) fields.code = rawCode.message;
  else {
    code = rawCode.value.toUpperCase();
    if (!DEPARTMENT_CODE_PATTERN.test(code)) fields.code = 'code must be 2 to 32 characters: capital letters, digits and underscores, starting with a letter.';
  }
  const description = validateDescription(data.description);
  if (!description.ok) fields.description = description.message;
  if (Object.keys(fields).length > 0 || !name.ok || code === null || !description.ok) return { ok: false, fields };
  return { ok: true, input: { name: name.value, code, description: description.value } };
}

export type MetadataChanges = { name?: string; description?: string | null };

/** 8.1f-2: a partial update of name and/or description; an empty patch is invalid. */
export function validateMetadata(data: Record<string, unknown>): Validation<MetadataChanges> | { ok: false; empty: true } {
  if (!('name' in data) && !('description' in data)) return { ok: false, empty: true };
  const fields: Record<string, string> = {};
  const changes: MetadataChanges = {};
  if ('name' in data) {
    const name = validateName(data.name);
    if (name.ok) changes.name = name.value;
    else fields.name = name.message;
  }
  if ('description' in data) {
    const description = validateDescription(data.description);
    if (description.ok) changes.description = description.value;
    else fields.description = description.message;
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return { ok: true, input: changes };
}

// ---------- persistence (shared) ----------

export type DepartmentTx = Pick<Prisma.TransactionClient, 'department' | 'auditLog' | '$queryRaw'>;
export interface DepartmentDb {
  $transaction<R>(fn: (tx: DepartmentTx) => Promise<R>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel }): Promise<R>;
}

/** Columns read back after a mutation; the head's departmentId only decides its visibility and is never returned. */
export const DEPARTMENT_RESPONSE_SELECT = {
  id: true,
  name: true,
  code: true,
  description: true,
  isActive: true,
  headOfDepartment: { select: { id: true, name: true, designation: true, departmentId: true } },
} satisfies Prisma.DepartmentSelect;

export type DepartmentRecord = Prisma.DepartmentGetPayload<{ select: typeof DEPARTMENT_RESPONSE_SELECT }>;

type LockedDepartment = { id: string; name: string; code: string; description: string | null; isActive: boolean; headOfDepartmentId: string | null };

/** Row-locks the department for the rest of the transaction (serializes concurrent mutations of the same department). */
async function lockDepartment(tx: DepartmentTx, id: string): Promise<LockedDepartment | null> {
  const rows = await tx.$queryRaw<LockedDepartment[]>`
    SELECT d."id"::text AS id, d."name" AS name, d."code" AS code, d."description" AS description, d."isActive" AS "isActive",
           d."headOfDepartmentId"::text AS "headOfDepartmentId"
    FROM public."Department" d WHERE d."id" = ${id}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

type AuditEntry = { action: string; actorId: string; departmentId: string; details: Record<string, unknown>; ipAddress: string | null };

async function writeAudit(tx: DepartmentTx, entry: AuditEntry) {
  await tx.auditLog.create({
    data: {
      userId: entry.actorId,
      action: entry.action,
      entity: 'Department',
      entityId: entry.departmentId,
      details: JSON.stringify(entry.details),
      ipAddress: entry.ipAddress, // explicit: never the column's localhost default
    },
  });
}

const prismaCode = (error: unknown) => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined);
const isUniqueViolation = (error: unknown) => prismaCode(error) === 'P2002';
/** PostgreSQL serialization failure (40001) or deadlock (40P01): nothing was committed. */
function isConcurrencyAbort(error: unknown): boolean {
  if (prismaCode(error) === 'P2034') return true;
  const meta = typeof error === 'object' && error !== null ? (error as { meta?: { code?: unknown } }).meta : undefined;
  if (prismaCode(error) === 'P2010' && (meta?.code === '40001' || meta?.code === '40P01')) return true;
  return error instanceof Error && /code: ["`]?(?:40001|40P01)\b/i.test(error.message);
}

type Command = { actorId: string; ipAddress: string | null };

// ---------- 8.1f-1 create ----------

export type CreatedDepartment = { id: string; name: string; code: string; description: string | null; isActive: boolean };
export type CreateOutcome = { ok: true; department: CreatedDepartment } | { ok: false; code: 'DUPLICATE' };
export type CreateCommand = CreateInput & Command;

export interface CreateDeps extends AuthorityDeps {
  /** Performs the write (and its audit row) in one transaction. Throws on infrastructure failure. */
  create: (command: CreateCommand) => Promise<CreateOutcome>;
}

/**
 * Creates the department and its audit row in ONE transaction. Uniqueness is enforced by the database (unique name and
 * code), so concurrent creators cannot both succeed; the loser's transaction aborts and is reported as DUPLICATE with no
 * partial write. Any other failure (including a failing audit insert) rolls everything back and is rethrown.
 */
export async function createDepartment(db: DepartmentDb, command: CreateCommand): Promise<CreateOutcome> {
  try {
    return await db.$transaction(async (tx) => {
      const department = await tx.department.create({
        data: { name: command.name, code: command.code, description: command.description, isActive: true, headOfDepartmentId: null },
        select: { id: true, name: true, code: true, description: true, isActive: true },
      });
      await writeAudit(tx, {
        action: 'DEPARTMENT_CREATE',
        actorId: command.actorId,
        departmentId: department.id,
        details: { name: department.name, code: department.code, description: department.description },
        ipAddress: command.ipAddress,
      });
      return { ok: true as const, department };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, code: 'DUPLICATE' };
    throw error;
  }
}

/** POST /api/departments */
export async function handleCreateDepartment(request: Request, deps: CreateDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, deps);
  if (!authority.ok) return authority.response;
  const body = await readFields(request, CREATE_FIELDS);
  if (!body.ok) return body.response;
  const validated = validateCreate(body.data);
  if (!validated.ok) return json({ error: DEPARTMENT_MUTATION_ERRORS.invalid }, 400, { fields: validated.fields });

  try {
    const outcome = await deps.create({ ...validated.input, actorId: authority.ctx.actorId, ipAddress: getClientIp(request) });
    if (!outcome.ok) return fail(409, DEPARTMENT_MUTATION_ERRORS.duplicate);
    const d = outcome.department;
    return json({ id: d.id, name: d.name, code: d.code, description: d.description, isActive: d.isActive, headOfDepartment: null }, 201);
  } catch {
    return fail(503, DEPARTMENT_MUTATION_ERRORS.unavailable);
  }
}

// ---------- shared response for 8.1f-2..4 ----------

export type DepartmentResponse = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  headOfDepartment: { id: string; name: string; designation: string } | null;
};

/** The explicit allowlist; the head appears only if the actor may independently see that employee. */
export function toDepartmentResponse(ctx: ActorContext, d: DepartmentRecord): DepartmentResponse {
  return { id: d.id, name: d.name, code: d.code, description: d.description, isActive: d.isActive, headOfDepartment: visibleManager(ctx, d.headOfDepartment) };
}

type MutationOutcome<C extends string> = { ok: true; department: DepartmentRecord; changed: boolean } | { ok: false; code: C };

// ---------- 8.1f-2 metadata ----------

export type MetadataCommand = Command & { departmentId: string; changes: MetadataChanges };
export type MetadataOutcome = MutationOutcome<'NOT_FOUND' | 'DUPLICATE'>;

/** Locks the department, applies only real changes, audits before/after of the changed fields, in one transaction. */
export async function updateDepartmentMetadata(db: DepartmentDb, command: MetadataCommand): Promise<MetadataOutcome> {
  try {
    return await db.$transaction(async (tx) => {
      const current = await lockDepartment(tx, command.departmentId);
      if (!current) return { ok: false as const, code: 'NOT_FOUND' as const };
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const key of Object.keys(command.changes) as (keyof MetadataChanges)[]) {
        if (current[key] !== command.changes[key]) {
          before[key] = current[key];
          after[key] = command.changes[key];
        }
      }
      const changed = Object.keys(after).length > 0;
      const department = changed
        ? await tx.department.update({ where: { id: current.id }, data: after, select: DEPARTMENT_RESPONSE_SELECT })
        : await tx.department.findUniqueOrThrow({ where: { id: current.id }, select: DEPARTMENT_RESPONSE_SELECT });
      if (changed) {
        await writeAudit(tx, { action: 'DEPARTMENT_UPDATE', actorId: command.actorId, departmentId: current.id, details: { before, after }, ipAddress: command.ipAddress });
      }
      return { ok: true as const, department, changed };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, code: 'DUPLICATE' };
    throw error; // concurrency aborts are mapped to 409 by the handler
  }
}

export interface MetadataDeps extends AuthorityDeps {
  update: (command: MetadataCommand) => Promise<MetadataOutcome>;
}

/** PATCH /api/departments/[id] — body: name and/or description. The id comes only from the route. */
export async function handleUpdateDepartment(request: Request, departmentId: string, deps: MetadataDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, deps);
  if (!authority.ok) return authority.response;
  if (!isUuid(departmentId)) return fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound);
  const body = await readFields(request, METADATA_FIELDS);
  if (!body.ok) return body.response;
  const validated = validateMetadata(body.data);
  if (!validated.ok) {
    return 'empty' in validated ? fail(400, DEPARTMENT_MUTATION_ERRORS.emptyPatch) : json({ error: DEPARTMENT_MUTATION_ERRORS.invalid }, 400, { fields: validated.fields });
  }
  try {
    const outcome = await deps.update({ departmentId, changes: validated.input, actorId: authority.ctx.actorId, ipAddress: getClientIp(request) });
    if (!outcome.ok) {
      return outcome.code === 'NOT_FOUND' ? fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound) : fail(409, DEPARTMENT_MUTATION_ERRORS.duplicateName);
    }
    return json(toDepartmentResponse(authority.ctx, outcome.department), 200);
  } catch (error) {
    return isConcurrencyAbort(error) ? fail(409, DEPARTMENT_MUTATION_ERRORS.conflict) : fail(503, DEPARTMENT_MUTATION_ERRORS.unavailable);
  }
}

// ---------- 8.1f-3 head ----------

export type HeadCandidate = { id: string; status: string; departmentId: string | null };
export type HeadCommand = Command & {
  departmentId: string;
  headId: string | null;
  /** The actor's own employees.view decision for the (locked) candidate row. */
  canView: (candidate: HeadCandidate) => boolean;
};
export type HeadOutcome = MutationOutcome<'NOT_FOUND' | 'EMPLOYEE_NOT_FOUND' | 'INELIGIBLE'>;

/**
 * Locks the department FOR UPDATE and the candidate FOR SHARE (a concurrent deactivation or transfer of that person must
 * wait for this transaction), then re-checks on the locked row: visible to the actor (else EMPLOYEE_NOT_FOUND, so an
 * invisible employee looks exactly like a missing one), ACTIVE and a member of this department (else INELIGIBLE). Never
 * changes the employee; never creates membership.
 */
export async function setDepartmentHead(db: DepartmentDb, command: HeadCommand): Promise<HeadOutcome> {
  return db.$transaction(async (tx) => {
    const current = await lockDepartment(tx, command.departmentId);
    if (!current) return { ok: false as const, code: 'NOT_FOUND' as const };
    if (command.headId !== null) {
      const rows = await tx.$queryRaw<HeadCandidate[]>`
        SELECT e."id"::text AS id, e."status" AS status, e."departmentId"::text AS "departmentId"
        FROM public."Employee" e WHERE e."id" = ${command.headId}::uuid FOR SHARE`;
      const candidate = rows[0];
      if (!candidate || !command.canView(candidate)) return { ok: false as const, code: 'EMPLOYEE_NOT_FOUND' as const };
      if (candidate.status !== 'ACTIVE' || candidate.departmentId !== current.id) return { ok: false as const, code: 'INELIGIBLE' as const };
    }
    const changed = current.headOfDepartmentId !== command.headId;
    const department = changed
      ? await tx.department.update({ where: { id: current.id }, data: { headOfDepartmentId: command.headId }, select: DEPARTMENT_RESPONSE_SELECT })
      : await tx.department.findUniqueOrThrow({ where: { id: current.id }, select: DEPARTMENT_RESPONSE_SELECT });
    if (changed) {
      await writeAudit(tx, {
        action: command.headId === null ? 'DEPARTMENT_HEAD_CLEAR' : 'DEPARTMENT_HEAD_ASSIGN',
        actorId: command.actorId,
        departmentId: current.id,
        details: { previousHeadId: current.headOfDepartmentId, newHeadId: command.headId },
        ipAddress: command.ipAddress,
      });
    }
    return { ok: true as const, department, changed };
  });
}

export interface HeadDeps extends AuthorityDeps {
  setHead: (command: HeadCommand) => Promise<HeadOutcome>;
}

/** PATCH /api/departments/[id]/head — body: { headOfDepartmentId: uuid | null } (the key is required; null clears). */
export async function handleSetDepartmentHead(request: Request, departmentId: string, deps: HeadDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, deps);
  if (!authority.ok) return authority.response;
  if (!isUuid(departmentId)) return fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound);
  const body = await readFields(request, HEAD_FIELDS);
  if (!body.ok) return body.response;
  // An omitted key is never read as "clear": the caller must say null explicitly.
  if (!('headOfDepartmentId' in body.data)) {
    return json({ error: DEPARTMENT_MUTATION_ERRORS.invalid }, 400, { fields: { headOfDepartmentId: 'headOfDepartmentId is required (a UUID, or null to clear).' } });
  }
  const headId = body.data.headOfDepartmentId;
  if (headId !== null && !isUuid(headId)) {
    return json({ error: DEPARTMENT_MUTATION_ERRORS.invalid }, 400, { fields: { headOfDepartmentId: 'headOfDepartmentId must be a UUID or null.' } });
  }
  const ctx = authority.ctx;
  const canView = (c: HeadCandidate) =>
    canAccessRecord(ctx, EMPLOYEE_VIEW_PERMISSION, { employeeIds: [c.id], departmentIds: c.departmentId ? [c.departmentId] : [] }) === 'allow';
  try {
    const outcome = await deps.setHead({ departmentId, headId: headId as string | null, canView, actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (!outcome.ok) {
      if (outcome.code === 'NOT_FOUND') return fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound);
      if (outcome.code === 'EMPLOYEE_NOT_FOUND') return fail(404, DEPARTMENT_MUTATION_ERRORS.employeeNotFound);
      return fail(409, DEPARTMENT_MUTATION_ERRORS.headIneligible);
    }
    return json(toDepartmentResponse(ctx, outcome.department), 200);
  } catch (error) {
    return isConcurrencyAbort(error) ? fail(409, DEPARTMENT_MUTATION_ERRORS.conflict) : fail(503, DEPARTMENT_MUTATION_ERRORS.unavailable);
  }
}

// ---------- 8.1f-4 status ----------

export type StatusCommand = Command & { departmentId: string; isActive: boolean };
export type StatusOutcome = MutationOutcome<'NOT_FOUND' | 'HAS_ACTIVE_MEMBERS'>;

/**
 * READ COMMITTED (the default) with the department row locked FOR UPDATE, then the ACTIVE-member count as a SEPARATE
 * statement, so it runs on a fresh snapshot taken AFTER the lock was granted. Every path that can put an ACTIVE employee
 * into a department (reactivation, transfer) locks that department row FOR UPDATE first and holds it until commit, so the
 * count sees every committed change and none can slip in before this transaction commits.
 *
 * 8.1k (PostgreSQL validation): this was SERIALIZABLE, which is WRONG here. A serializable transaction takes its snapshot at
 * the start of its first statement, i.e. BEFORE waiting for the row lock; after a concurrent (READ COMMITTED) reactivation
 * committed, the count still used the old snapshot and the department was deactivated with an ACTIVE member, with no
 * serialization failure (the other transaction only locked the department row and is not SERIALIZABLE).
 * Only isActive changes: employees, reporting lines, grants, tasks, sales targets and the head are never touched.
 */
export async function setDepartmentStatus(db: DepartmentDb, command: StatusCommand): Promise<StatusOutcome> {
  return db.$transaction(
    async (tx) => {
      const current = await lockDepartment(tx, command.departmentId);
      if (!current) return { ok: false as const, code: 'NOT_FOUND' as const };
      if (!command.isActive && current.isActive) {
        const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM public."Employee" e WHERE e."departmentId" = ${current.id}::uuid AND e."status" = 'ACTIVE'`;
        if (Number(n) > 0) return { ok: false as const, code: 'HAS_ACTIVE_MEMBERS' as const };
      }
      const changed = current.isActive !== command.isActive;
      const department = changed
        ? await tx.department.update({ where: { id: current.id }, data: { isActive: command.isActive }, select: DEPARTMENT_RESPONSE_SELECT })
        : await tx.department.findUniqueOrThrow({ where: { id: current.id }, select: DEPARTMENT_RESPONSE_SELECT });
      if (changed) {
        await writeAudit(tx, {
          action: command.isActive ? 'DEPARTMENT_REACTIVATE' : 'DEPARTMENT_DEACTIVATE',
          actorId: command.actorId,
          departmentId: current.id,
          details: { before: { isActive: current.isActive }, after: { isActive: command.isActive } },
          ipAddress: command.ipAddress,
        });
      }
      return { ok: true as const, department, changed };
    },
  );
}

export interface StatusDeps extends AuthorityDeps {
  setStatus: (command: StatusCommand) => Promise<StatusOutcome>;
}

/** PATCH /api/departments/[id]/status — body: { isActive: boolean }. */
export async function handleSetDepartmentStatus(request: Request, departmentId: string, deps: StatusDeps): Promise<NextResponse> {
  const authority = await checkAuthority(request, deps);
  if (!authority.ok) return authority.response;
  if (!isUuid(departmentId)) return fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound);
  const body = await readFields(request, STATUS_FIELDS);
  if (!body.ok) return body.response;
  if (typeof body.data.isActive !== 'boolean') {
    return json({ error: DEPARTMENT_MUTATION_ERRORS.invalid }, 400, { fields: { isActive: 'isActive is required and must be true or false.' } });
  }
  try {
    const outcome = await deps.setStatus({ departmentId, isActive: body.data.isActive, actorId: authority.ctx.actorId, ipAddress: getClientIp(request) });
    if (!outcome.ok) {
      return outcome.code === 'NOT_FOUND' ? fail(404, DEPARTMENT_MUTATION_ERRORS.departmentNotFound) : fail(409, DEPARTMENT_MUTATION_ERRORS.hasActiveMembers);
    }
    return json(toDepartmentResponse(authority.ctx, outcome.department), 200);
  } catch (error) {
    return isConcurrencyAbort(error) ? fail(409, DEPARTMENT_MUTATION_ERRORS.conflict) : fail(503, DEPARTMENT_MUTATION_ERRORS.unavailable);
  }
}
