import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createEmployee, handleCreateEmployee, handleEmployeeFormOptions, makeEmployeeNumber, validateEmployeeCreation, type EmployeeCreateDb } from './employee-creation';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';
import { AUTH_ERRORS } from './auth-core';

const DEPARTMENT = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'http://localhost:3000';
const hold = (permission: string, scope: string): RawHolding => ({ source: 'role', sourceCode: 'HR', permission, scope, isSensitive: false });
const hr: RawActorData = { actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true }, roles: [{ code: 'HR', isProtected: false }], bundles: [], holdings: [hold('employees.manage', 'ORG')], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] } };
function auth(data: RawActorData | null) {
  return () => authorizePermission({ resolveIdentity: async () => data ? { ok: true, employee: { id: data.actor.id } } : { ok: false, status: 401, error: AUTH_ERRORS.unauthenticated }, loadActorData: async () => data as RawActorData }, 'employees.manage');
}
const input = (email: string) => ({ name: 'Test Person', email, designation: 'Engineer', departmentId: DEPARTMENT, joiningDate: new Date('2026-01-02T00:00:00.000Z'), actorId: ACTOR, ipAddress: '192.0.2.10' });

function fakeDb(options: { auditFails?: boolean } = {}) {
  const state = { next: 0, employees: [] as Record<string, unknown>[], audits: [] as Record<string, unknown>[] };
  let tail = Promise.resolve();
  const db = {
    $transaction: async <T>(fn: (tx: never) => Promise<T>) => {
      let release!: () => void;
      const previous = tail;
      tail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const employeesBefore = [...state.employees]; const auditsBefore = [...state.audits];
      try {
        const tx = {
          $queryRaw: async (strings: TemplateStringsArray) => strings.join('').includes('employee-create:number') ? [{ value: BigInt(++state.next) }] : [{ id: DEPARTMENT, isActive: true }],
          department: { findUnique: async () => ({ id: DEPARTMENT, isActive: true }) },
          employee: {
            findFirst: async ({ where }: { where: { email: { equals: string } } }) => state.employees.find((row) => String(row.email).toLowerCase() === where.email.equals.toLowerCase()) ?? null,
            create: async ({ data, select }: { data: Record<string, unknown>; select: unknown }) => {
              const row = { ...data, id: randomUUID(), employeeId: data.employeeId, department: data.departmentId ? { id: DEPARTMENT, name: 'Engineering' } : null };
              state.employees.push(row); return row;
            },
          },
          auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { if (options.auditFails) throw new Error('audit unavailable'); state.audits.push(data); return data; } },
        };
        return await fn(tx as never);
      } catch (error) {
        state.employees = employeesBefore; state.audits = auditsBefore; throw error;
      } finally { release(); }
    },
  } as unknown as EmployeeCreateDb;
  return { db, state };
}

test('employee number formatter pads to six digits without truncating larger values', () => {
  assert.equal(makeEmployeeNumber(BigInt(1)), 'AWF-000001');
  assert.equal(makeEmployeeNumber(BigInt(999999)), 'AWF-999999');
  assert.equal(makeEmployeeNumber(BigInt(1000000)), 'AWF-1000000');
});

test('creation accepts only the employee profile fields and validates normalized data', () => {
  const parsed = validateEmployeeCreation({ name: '  Test Person ', email: ' Test@Example.com ', designation: ' Engineer ', departmentId: DEPARTMENT, joiningDate: '2026-01-02' });
  assert.deepEqual(parsed, { ok: true, value: { name: 'Test Person', email: 'test@example.com', designation: 'Engineer', departmentId: DEPARTMENT, joiningDate: new Date('2026-01-02T00:00:00.000Z') } });
});

test('department is optional for organization-scoped employee managers', async () => {
  const parsed = validateEmployeeCreation({ name: 'Test Person', email: 'test@example.com', designation: 'Engineer', departmentId: '', joiningDate: '2026-01-02' });
  assert.ok(parsed.ok);
  if (parsed.ok) assert.equal(parsed.value.departmentId, null);
  const f = fakeDb();
  const created = await createEmployee(f.db, { ...input('unassigned@example.com'), departmentId: null });
  assert.equal(created.ok, true);
  if (created.ok) assert.equal(created.employee.department, null);
  assert.equal(f.state.audits[0].details, JSON.stringify({ employeeId: 'AWF-000001', departmentId: null, fields: ['name', 'email', 'designation', 'departmentId', 'joiningDate'], identityVerified: false, authLinked: false }));
});

test('creation rejects privileged fields, invalid inputs and malformed dates', () => {
  for (const body of [
    { name: 'A', email: 'a@b.co', designation: 'D', departmentId: 'd1', joiningDate: '2026-01-02', employeeId: 'AWF-000001' },
    { name: '', email: 'a@b.co', designation: 'D', departmentId: 'd1', joiningDate: '2026-01-02' },
    { name: 'A', email: 'bad', designation: 'D', departmentId: 'd1', joiningDate: '2026-01-02' },
    { name: 'A', email: 'a@b.co', designation: 'D', departmentId: 'd1', joiningDate: '2026-02-31' },
    { name: 'A', email: 'a@b.co', designation: 'D', departmentId: 'd1', joiningDate: '2026-01-02', role: 'ADMIN' },
  ]) assert.equal(validateEmployeeCreation(body).ok, false);
});

test('concurrent creates receive unique sequential numbers and each requires its audit row', async () => {
  const f = fakeDb();
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => createEmployee(f.db, input(`person${i}@example.com`))));
  const numbers = results.map((result) => result.ok ? result.employee.employeeId : '');
  assert.equal(new Set(numbers).size, 12);
  assert.deepEqual(numbers, Array.from({ length: 12 }, (_, i) => `AWF-${String(i + 1).padStart(6, '0')}`));
  assert.equal(f.state.audits.length, 12);
  assert.ok(f.state.employees.every((row) => row.identityVerifiedAt === null && row.identityVerifiedById === null && row.authUserId === null && !('role' in row)));
});

test('audit failure aborts employee creation', async () => {
  const f = fakeDb({ auditFails: true });
  await assert.rejects(createEmployee(f.db, input('audit@example.com')));
  assert.equal(f.state.employees.length, 0);
  assert.equal(f.state.audits.length, 0);
});

test('duplicate emails are rejected case-insensitively', async () => {
  const f = fakeDb();
  assert.equal((await createEmployee(f.db, input('same@example.com'))).ok, true);
  assert.deepEqual(await createEmployee(f.db, input('SAME@EXAMPLE.COM')), { ok: false, code: 'EMAIL_EXISTS' });
  assert.equal(f.state.employees.length, 1);
  assert.equal(f.state.audits.length, 1);
});

test('migration seeds above existing AWF identifiers and grants only runtime sequence usage; applied guard keeps IDs immutable', async () => {
  const migration = await readFile(resolve(process.cwd(), 'prisma/migrations/20261214100000_employee_number_sequence/migration.sql'), 'utf8');
  const guard = await readFile(resolve(process.cwd(), 'prisma/migrations/20261207100000_h3_employee_audit_protection/migration.sql'), 'utf8');
  assert.match(migration, /LOCK TABLE public\."Employee" IN ACCESS EXCLUSIVE MODE/);
  assert.match(migration, /CREATE SEQUENCE public\."EmployeeNumber_seq" AS bigint/);
  assert.match(migration, /MAX\(CASE[\s\S]*\^AWF-\[0-9\]\{1,19\}\$/);
  assert.match(migration, /setval\('public\."EmployeeNumber_seq"'::regclass, highest::bigint, true\)/);
  assert.match(migration, /GRANT USAGE ON SEQUENCE public\."EmployeeNumber_seq" TO awfishub_app/);
  assert.doesNotMatch(migration, /GRANT (?:SELECT|UPDATE|ALL).*EmployeeNumber_seq/i);
  assert.match(guard, /Employee_h3_identity_immutable/);
  assert.match(guard, /Employee\.employeeId is immutable/);
});

test('unauthorized creation is rejected before create is called', async () => {
  let called = false;
  const request = new Request(`${ORIGIN}/api/employees`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Person', email: 'person@example.com', designation: 'Engineer', departmentId: DEPARTMENT, joiningDate: '2026-01-02' }) });
  const response = await handleCreateEmployee(request, { authorize: auth(null), create: async () => { called = true; throw new Error('unreachable'); } });
  assert.equal(response.status, 401);
  assert.equal(called, false);
});

test('department-scoped managers cannot create outside their authorized department', async () => {
  const scoped: RawActorData = { ...hr, holdings: [], departmentGrants: [{ permission: 'employees.manage', departmentId: DEPARTMENT }] };
  const otherDepartment = '33333333-3333-4333-8333-333333333333';
  let called = false;
  const request = new Request(`${ORIGIN}/api/employees`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Person', email: 'person@example.com', designation: 'Engineer', departmentId: otherDepartment, joiningDate: '2026-01-02' }) });
  const response = await handleCreateEmployee(request, { authorize: auth(scoped), create: async () => { called = true; throw new Error('unreachable'); } });
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test('client-supplied employee number and privileged fields are refused by the create endpoint', async () => {
  const request = new Request(`${ORIGIN}/api/employees`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Person', email: 'person@example.com', designation: 'Engineer', departmentId: DEPARTMENT, joiningDate: '2026-01-02', employeeId: 'AWF-000001', role: 'ADMIN' }) });
  const response = await handleCreateEmployee(request, { authorize: auth(hr), create: async () => { throw new Error('unreachable'); } });
  assert.equal(response.status, 400);
});

test('employee creation options use employees.manage scope and do not require departments.view', async () => {
  let departmentWhere: unknown;
  let employeeWhere: unknown;
  const response = await handleEmployeeFormOptions({
    authorize: async () => { const result = await auth(hr)(); if (!result.ok) throw new Error('expected eligible HR'); return result; },
    listDepartments: async (where) => { departmentWhere = where; return []; },
    listDesignations: async (where) => { employeeWhere = where; return [{ designation: 'Engineer' }, { designation: 'Engineer' }]; },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(departmentWhere, {});
  assert.deepEqual(employeeWhere, {});
  assert.deepEqual(await response.json(), { departments: [], designations: ['Engineer'] });
});

test('unauthorized employees cannot load employee creation options', async () => {
  let queried = false;
  const response = await handleEmployeeFormOptions({
    authorize: async () => auth(null)(),
    listDepartments: async () => { queried = true; return []; },
    listDesignations: async () => { queried = true; return []; },
  });
  assert.equal(response.status, 401);
  assert.equal(queried, false);
});

test('authorized HR form-options to synthetic unassigned employee creation completes without activating access', async () => {
  const context = await auth(hr)();
  assert.ok(context.ok);
  if (!context.ok) return;
  const db = fakeDb();
  const options = await handleEmployeeFormOptions({
    authorize: async () => context,
    listDepartments: async () => [],
    listDesignations: async () => [],
  });
  assert.equal(options.status, 200);
  assert.deepEqual(await options.json(), { departments: [], designations: [] });
  const request = new Request(`${ORIGIN}/api/employees`, {
    method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'DEMO-HR-CREATE-TEST', email: 'hr-create-test@awfishub.test', designation: 'QA Test Employee', departmentId: '', joiningDate: '2026-12-12' }),
  });
  const response = await handleCreateEmployee(request, { authorize: async () => context, create: (command) => createEmployee(db.db, command) });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.match(created.employeeId, /^AWF-\d{6,}$/);
  assert.equal(created.department, null);
  assert.equal(db.state.employees[0].identityVerifiedAt, null);
  assert.equal(db.state.employees[0].authUserId, null);
  assert.equal('role' in db.state.employees[0], false);
  assert.equal(db.state.audits.length, 1);
});
