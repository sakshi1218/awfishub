import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AUTHZ_ERRORS, accessScope, canAccessRecord, hasPermission, scopeWhere, type ActorContext, type ContextResult, type WhereFragment } from './authz-core';
import { getClientIp } from './account-link-handlers';
import { AUTH_ERRORS } from './auth-core';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';
import { writeAudit } from './employee-mutations';

export const EMPLOYEE_CREATE_PERMISSION = 'employees.manage';
export const EMPLOYEE_CREATE_FIELDS = ['name', 'email', 'designation', 'departmentId', 'joiningDate'] as const;
const MAX_BYTES = 2048;
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
const errorResponse = (error: string, status: number, fields?: Record<string, string>) => json({ error, ...(fields ? { fields } : {}) }, status);

export function makeEmployeeNumber(value: bigint): string {
  const digits = value.toString();
  if (value < BigInt(1)) throw new RangeError('Employee number must be positive.');
  return `AWF-${digits.length < 6 ? digits.padStart(6, '0') : digits}`;
}

export type EmployeeCreationInput = { name: string; email: string; designation: string; departmentId: string | null; joiningDate: Date };
export function validateEmployeeCreation(body: unknown): { ok: true; value: EmployeeCreationInput } | { ok: false; fields?: Record<string, string>; forbidden?: string[] } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false };
  const record = body as Record<string, unknown>;
  const forbidden = Object.keys(record).filter((key) => !(EMPLOYEE_CREATE_FIELDS as readonly string[]).includes(key));
  if (forbidden.length) return { ok: false, forbidden: forbidden.sort() };
  const fields: Record<string, string> = {};
  const clean = (key: string) => typeof record[key] === 'string' ? (record[key] as string).trim() : '';
  const name = clean('name');
  const email = clean('email').toLowerCase();
  const designation = clean('designation');
  const rawDepartmentId = clean('departmentId');
  const departmentId = rawDepartmentId || null;
  const joiningDate = clean('joiningDate');
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f-\u009f]/.test(name)) fields.name = 'Enter a name of 1 to 120 characters.';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = 'Enter a valid work email address.';
  if (!designation || designation.length > 120 || /[\u0000-\u001f\u007f-\u009f]/.test(designation)) fields.designation = 'Enter a designation of 1 to 120 characters.';
  if (departmentId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(departmentId)) fields.departmentId = 'Select a valid department.';
  const date = new Date(`${joiningDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== joiningDate) fields.joiningDate = 'Enter a valid joining date.';
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, value: { name, email, designation, departmentId, joiningDate: date } };
}

type CreatedEmployee = { id: string; employeeId: string; name: string; email: string; designation: string; status: string; joiningDate: Date; department: { id: string; name: string } | null };
type CreateCommand = EmployeeCreationInput & { actorId: string; ipAddress: string | null };
export type EmployeeCreateOutcome = { ok: true; employee: CreatedEmployee } | { ok: false; code: 'DEPARTMENT_NOT_FOUND' | 'DEPARTMENT_INACTIVE' | 'EMAIL_EXISTS' | 'FORBIDDEN' };
export type EmployeeCreateTx = Pick<Prisma.TransactionClient, 'employee' | 'department' | 'auditLog' | '$queryRaw'>;
export interface EmployeeCreateDb { $transaction<R>(fn: (tx: EmployeeCreateTx) => Promise<R>): Promise<R> }

export async function createEmployee(db: EmployeeCreateDb, command: CreateCommand): Promise<EmployeeCreateOutcome> {
  try {
    return await db.$transaction(async (tx) => {
      const departments = command.departmentId
        ? await tx.$queryRaw<{ id: string; isActive: boolean }[]>`
          /* employee-create:department-lock */ SELECT d."id"::text AS id, d."isActive" AS "isActive"
          FROM public."Department" d WHERE d."id" = ${command.departmentId}::uuid FOR UPDATE`
        : [];
      const department = departments[0] ?? null;
      if (command.departmentId && !department) return { ok: false as const, code: 'DEPARTMENT_NOT_FOUND' as const };
      if (department && !department.isActive) return { ok: false as const, code: 'DEPARTMENT_INACTIVE' as const };
      if (await tx.employee.findFirst({ where: { email: { equals: command.email, mode: 'insensitive' } }, select: { id: true } })) return { ok: false as const, code: 'EMAIL_EXISTS' as const };
      const numbers = await tx.$queryRaw<{ value: bigint }[]>`
        /* employee-create:number */ SELECT nextval('public."EmployeeNumber_seq"'::regclass) AS value`;
      const value = numbers[0]?.value;
      if (typeof value !== 'bigint' || value < BigInt(1)) throw new Error('Employee number sequence returned no value.');
      const employeeId = makeEmployeeNumber(value);
      const created = await tx.employee.create({
        data: { id: randomUUID(), employeeId, name: command.name, email: command.email, designation: command.designation, departmentId: department?.id ?? null, joiningDate: command.joiningDate, status: 'ACTIVE', identityVerifiedAt: null, identityVerifiedById: null, authUserId: null },
        select: { id: true, employeeId: true, name: true, email: true, designation: true, status: true, joiningDate: true, department: { select: { id: true, name: true } } },
      });
      await writeAudit(tx, { action: 'EMPLOYEE_CREATE', entity: 'Employee', entityId: created.id, actorId: command.actorId, ipAddress: command.ipAddress, details: { employeeId: created.employeeId, departmentId: department?.id ?? null, fields: ['name', 'email', 'designation', 'departmentId', 'joiningDate'], identityVerified: false, authLinked: false } });
      return { ok: true as const, employee: created };
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'P2002') {
      const target = (error as { meta?: { target?: unknown } }).meta?.target;
      if ((Array.isArray(target) && target.includes('email')) || (typeof target === 'string' && target.includes('email'))) return { ok: false, code: 'EMAIL_EXISTS' };
    }
    throw error;
  }
}

export interface EmployeeCreateDeps { authorize: () => Promise<ContextResult>; create: (command: CreateCommand) => Promise<EmployeeCreateOutcome> }

export interface EmployeeFormOptionsDeps {
  authorize: () => Promise<ContextResult>;
  listDepartments: (where: WhereFragment) => Promise<{ id: string; name: string }[]>;
  listDesignations: (where: WhereFragment) => Promise<{ designation: string }[]>;
}

/** Form-only catalogue data; employees.manage defines both access and destination scope. */
export async function handleEmployeeFormOptions(deps: EmployeeFormOptionsDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try { auth = await deps.authorize(); } catch { return errorResponse(AUTH_ERRORS.unavailable, 503); }
  if (!auth.ok) return errorResponse(auth.error, auth.status);
  const ctx = auth.ctx;
  const departmentScope = accessScope(ctx, EMPLOYEE_CREATE_PERMISSION);
  const employeeScope = scopeWhere(ctx, EMPLOYEE_CREATE_PERMISSION, { employee: ['id'], department: ['departmentId'] });
  if (departmentScope.kind === 'none' || !employeeScope.ok) return errorResponse(AUTHZ_ERRORS.forbidden, 403);
  const departmentWhere: WhereFragment = departmentScope.kind === 'org' ? {} : { id: { in: Array.from(departmentScope.departmentIds) } };
  try {
    const [departments, designationRows] = await Promise.all([
      deps.listDepartments(departmentWhere),
      deps.listDesignations(employeeScope.where),
    ]);
    const designations = Array.from(new Set(designationRows.map((row) => row.designation.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    return json({ departments, designations }, 200);
  } catch {
    return errorResponse('Employee creation options are temporarily unavailable.', 503);
  }
}

export async function handleCreateEmployee(request: Request, deps: EmployeeCreateDeps): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return errorResponse('Invalid request origin.', 403);
  let auth: ContextResult;
  try { auth = await deps.authorize(); } catch { return errorResponse(AUTH_ERRORS.unavailable, 503); }
  if (!auth.ok) return errorResponse(auth.error, auth.status);
  const ctx: ActorContext = auth.ctx;
  if (!hasPermission(ctx, EMPLOYEE_CREATE_PERMISSION)) return errorResponse(AUTHZ_ERRORS.forbidden, 403);
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > MAX_BYTES) return errorResponse('Request body too large.', 413);
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return errorResponse('Content-Type must be application/json.', 415);
  let body: unknown;
  try { const text = await request.text(); if (text.length > MAX_BYTES) return errorResponse('Request body too large.', 413); body = JSON.parse(text); } catch { return errorResponse('The request body must be a JSON object.', 400); }
  const parsed = validateEmployeeCreation(body);
  if (!parsed.ok) return parsed.forbidden ? errorResponse('The request contains fields that cannot be set here.', 400, Object.fromEntries(parsed.forbidden.map((field) => [field, 'This field cannot be set here.']))) : errorResponse('The request is invalid.', 400, parsed.fields);
  const scope = accessScope(ctx, EMPLOYEE_CREATE_PERMISSION);
  if (scope.kind !== 'org' && !(scope.kind === 'limited' && parsed.value.departmentId !== null && scope.departmentIds.has(parsed.value.departmentId))) return errorResponse(AUTHZ_ERRORS.forbidden, 403);
  try {
    const result = await deps.create({ ...parsed.value, actorId: ctx.actorId, ipAddress: getClientIp(request) });
    if (!result.ok) {
      if (result.code === 'DEPARTMENT_NOT_FOUND') return errorResponse('Department not found.', 404);
      if (result.code === 'DEPARTMENT_INACTIVE') return errorResponse('The selected department is inactive.', 409);
      if (result.code === 'EMAIL_EXISTS') return errorResponse('An employee with this email already exists.', 409);
      return errorResponse(AUTHZ_ERRORS.forbidden, 403);
    }
    return json(result.employee, 201);
  } catch {
    return errorResponse('Employee records are temporarily unavailable.', 503);
  }
}
