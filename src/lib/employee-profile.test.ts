// Run: node --import tsx --test src/lib/employee-profile.test.ts
// Milestone 8.1i: PATCH /api/employees/[id] (administrative profile update). Identity and RBAC data feed the REAL 7C core;
// a small in-memory database answers the employee lock, rolls failed transactions back and records audit rows. A model of
// the transaction behaviour, NOT a PostgreSQL test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  EMPLOYEE_MUTATION_ERRORS,
  handleUpdateEmployeeProfile,
  PROFILE_FIELDS,
  updateEmployeeProfile,
  validateProfile,
  type EmployeeDb,
  type EmployeeTx,
} from './employee-mutations';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, PROTECTED_FIELDS, type RawActorData, type RawHolding } from './authz-core';

const ORIGIN = 'http://localhost:3000';
const D = { a: randomUUID(), b: randomUUID() };
const E = { founder: randomUUID(), member: randomUUID(), other: randomUUID() };

const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const org = (code: string, source: RawHolding['source'] = 'role') => [hold('employees.manage', 'ORG', source, code), hold('employees.view', 'ORG', source, code)];
const ACTORS: Record<string, RawActorData> = {
  founder: actor(E.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: org('FOUNDER') }),
  elevated: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }], holdings: org('ELEVATED_DIRECTOR', 'bundle') }),
  admin: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: org('ADMIN') }),
  hr: actor(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: org('HR') }),
  director: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')] }),
  manager: actor(randomUUID(), { roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')] }),
  opsHead: actor(randomUUID(), { roles: [{ code: 'OPERATIONS_HEAD', isProtected: false }], holdings: [hold('leave.view', 'ORG', 'role', 'OPERATIONS_HEAD')] }),
  employee: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }),
  deptA: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'employees.manage', departmentId: D.a }, { permission: 'employees.view', departmentId: D.a }] }),
};

type Emp = { id: string; employeeId: string; name: string; email: string; phone: string | null; avatarUrl: string | null; designation: string; role: string; status: string; joiningDate: Date; departmentId: string | null; reportingManagerId: string | null };
type Audit = { userId: string; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };
const emp = (id: string, name: string, dept: string | null): Emp => ({
  id, employeeId: `ML-${name.slice(0, 3).toUpperCase()}`, name, email: `${name.toLowerCase()}@x.example`, phone: '+91 98765 43210', avatarUrl: null,
  designation: 'Staff', role: 'EMPLOYEE', status: 'ACTIVE', joiningDate: new Date('2025-01-01T00:00:00Z'), departmentId: dept, reportingManagerId: null,
});

function createFakeDb() {
  const state = {
    employees: [emp(E.founder, 'Founder', null), emp(E.member, 'Member', D.a), emp(E.other, 'Other', D.b)],
    founders: new Set<string>([E.founder]),
    audits: [] as Audit[],
  };
  const hooks: { failAudit?: boolean; abort?: boolean } = {};
  const log = { transactions: 0, updates: [] as Record<string, unknown>[], raw: [] as string[] };
  const detail = (e: Emp) => ({
    id: e.id, employeeId: e.employeeId, name: e.name, email: e.email, avatarUrl: e.avatarUrl, designation: e.designation, role: e.role,
    status: e.status, joiningDate: e.joiningDate, departmentId: e.departmentId, department: e.departmentId ? { id: e.departmentId, name: 'Dept' } : null, reportingManager: null,
  });
  const db: EmployeeDb = {
    $transaction: async (fn) => {
      log.transactions++;
      const undo: (() => void)[] = [];
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const tag = strings.join('?').match(/\/\* ([a-z:-]+) \*\//)?.[1];
          log.raw.push(String(tag));
          if (tag === 'employee:lock') {
            const e = state.employees.find((x) => x.id === values[0]);
            return e ? [{ id: e.id, status: e.status, departmentId: e.departmentId, isFounder: state.founders.has(e.id) }] : [];
          }
          throw new Error(`unexpected raw query ${tag}`);
        },
        employee: {
          findUniqueOrThrow: async ({ where, select }: { where: { id: string }; select: Record<string, unknown> }) => {
            const e = state.employees.find((x) => x.id === where.id)!;
            if ('department' in select) return detail(e);
            return Object.fromEntries(Object.keys(select).map((k) => [k, e[k as keyof Emp]]));
          },
          update: async ({ where, data }: { where: { id: string }; data: Partial<Emp> }) => {
            const e = state.employees.find((x) => x.id === where.id)!;
            const before = { ...e };
            Object.assign(e, data);
            log.updates.push({ ...data });
            undo.push(() => Object.assign(e, before));
            return { id: e.id };
          },
        },
        auditLog: {
          create: async ({ data }: { data: Audit }) => {
            if (hooks.failAudit) throw new Error('audit insert failed');
            state.audits.push(data);
            undo.push(() => state.audits.splice(state.audits.indexOf(data), 1));
            return data;
          },
        },
      } as unknown as EmployeeTx;
      try {
        const result = await fn(tx);
        if (hooks.abort) { hooks.abort = false; throw Object.assign(new Error('write conflict'), { code: 'P2034' }); }
        return result;
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        throw error;
      }
    },
  };
  return { db, state, hooks, log };
}

type Who = RawActorData | 'unauthenticated' | 'unavailable';
const authorizeAs = (who: Who) => () =>
  authorizePermission(
    {
      resolveIdentity: async () =>
        who === 'unauthenticated' ? { ok: false, status: 401, error: AUTH_ERRORS.unauthenticated }
          : who === 'unavailable' ? { ok: false, status: 503, error: AUTH_ERRORS.unavailable }
            : { ok: true, employee: { id: who.actor.id } },
      loadActorData: async () => who as RawActorData,
    },
    'employees.manage',
  );
type Init = { body?: string; headers?: Record<string, string> };
async function patch(who: Who, id: string, payload: unknown, fake = createFakeDb(), init: Init = {}) {
  const body = init.body ?? JSON.stringify(payload);
  const request = new Request(`${ORIGIN}/api/employees/${id}`, {
    method: 'PATCH', body, headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const response = await handleUpdateEmployeeProfile(request, id, { authorize: authorizeAs(who), update: (c) => updateEmployeeProfile(fake.db, c) });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), fake };
}
const person = (fake: ReturnType<typeof createFakeDb>, id: string) => fake.state.employees.find((e) => e.id === id)!;
const untouched = (fake: ReturnType<typeof createFakeDb>) => fake.log.updates.length === 0 && fake.state.audits.length === 0;

test('8.1i profile: the writable allowlist is exactly the five approved fields and none of them is protected', () => {
  assert.deepEqual([...PROFILE_FIELDS], ['name', 'designation', 'phone', 'avatarUrl', 'joiningDate']);
  for (const f of PROFILE_FIELDS) assert.equal(PROTECTED_FIELDS.has(f), false, f);
});

test('8.1i profile: FOUNDER, ELEVATED_DIRECTOR, ADMIN and HR update a profile; one audit row with only the changed fields', async () => {
  for (const name of ['founder', 'elevated', 'admin', 'hr']) {
    const r = await patch(ACTORS[name], E.member, { name: '  Member Renamed ', designation: 'Staff', phone: null, joiningDate: '2024-02-29' });
    assert.equal(r.status, 200, name);
    assert.equal(r.cache, 'no-store');
    const m = person(r.fake, E.member);
    assert.equal(m.name, 'Member Renamed');
    assert.equal(m.phone, null);
    assert.equal(m.joiningDate.toISOString(), '2024-02-29T00:00:00.000Z');
    assert.deepEqual(r.fake.log.updates, [{ name: 'Member Renamed', phone: null, joiningDate: new Date('2024-02-29T00:00:00Z') }], 'designation unchanged: not written');
    assert.equal(r.fake.state.audits.length, 1);
    const a = r.fake.state.audits[0];
    assert.equal(a.action, 'EMPLOYEE_PROFILE_UPDATE');
    assert.equal(a.entity, 'Employee');
    assert.equal(a.entityId, E.member);
    assert.equal(a.userId, ACTORS[name].actor.id);
    assert.deepEqual(JSON.parse(a.details), {
      fields: ['joiningDate', 'name', 'phone'],
      before: { name: 'Member', phone: '+91 98765 43210', joiningDate: '2025-01-01' },
      after: { name: 'Member Renamed', phone: null, joiningDate: '2024-02-29' },
    });
    // The response is the safe detail allowlist (no phone, authUserId, reporting ids or RBAC data).
    assert.deepEqual(Object.keys(r.body).sort(), ['avatarUrl', 'department', 'designation', 'email', 'employeeId', 'id', 'joiningDate', 'name', 'reportingManager', 'role', 'status'].sort());
  }
});

test('8.1i profile: an update that changes nothing writes nothing and audits nothing (200)', async () => {
  const r = await patch(ACTORS.admin, E.member, { name: 'Member', designation: 'Staff', joiningDate: '2025-01-01' });
  assert.equal(r.status, 200);
  assert.ok(untouched(r.fake));
});

test('8.1i profile: protected, unknown and out-of-scope keys are rejected by name (400), never ignored', async () => {
  const bad = ['employeeId', 'departmentId', 'status', 'role', 'roles', 'grants', 'reportingManagerId', 'reportingDirectorId', 'authUserId', 'supabaseId',
    'email', 'isDemo', 'identityVerifiedAt', 'id', 'createdAt', 'leaveBalanceCasual', 'responsibilities', 'headOfDepartmentId', 'constructor'];
  for (const key of bad) {
    const r = await patch(ACTORS.founder, E.member, { name: 'Valid Name', [key]: 'x' });
    assert.equal(r.status, 400, key);
    assert.equal(r.body.error, EMPLOYEE_MUTATION_ERRORS.invalidFields);
    assert.deepEqual(r.body.fields, [key]);
    assert.ok(untouched(r.fake), key);
    assert.equal(r.fake.log.transactions, 0);
  }
  const proto = await patch(ACTORS.founder, E.member, null, undefined, { body: '{"name":"Valid","__proto__":{"status":"INACTIVE"}}' });
  assert.equal(proto.status, 400);
  assert.equal(proto.fake.log.transactions, 0);
});

test('8.1i profile: empty, non-object and invalid values are rejected (400) with nothing written', async () => {
  const cases: [string, unknown][] = [
    ['empty', {}], ['array', ['name']], ['null', null], ['string', 'name'],
    ['blank name', { name: '   ' }], ['numeric name', { name: 5 }], ['long name', { name: 'x'.repeat(121) }], ['control chars', { name: 'A\u0000B' }],
    ['line separator', { designation: 'A\u2028B' }], ['null designation', { designation: null }], ['null name', { name: null }],
    ['phone letters', { phone: 'call me' }], ['phone short', { phone: '12345' }], ['phone number type', { phone: 9876543210 }],
    ['avatar http', { avatarUrl: 'http://cdn.example/a.png' }], ['avatar js', { avatarUrl: 'javascript:alert(1)' }], ['avatar creds', { avatarUrl: 'https://u:p@cdn.example/a.png' }],
    ['avatar relative', { avatarUrl: '/a.png' }], ['avatar long', { avatarUrl: `https://cdn.example/${'a'.repeat(1100)}` }],
    ['date format', { joiningDate: '01/02/2025' }], ['date time', { joiningDate: '2025-01-01T00:00:00Z' }], ['date impossible', { joiningDate: '2025-02-30' }],
    ['date null', { joiningDate: null }], ['date ancient', { joiningDate: '1900-01-01' }], ['date number', { joiningDate: 20250101 }],
  ];
  for (const [label, payload] of cases) {
    const r = await patch(ACTORS.admin, E.member, payload);
    assert.equal(r.status, 400, label);
    assert.equal(r.cache, 'no-store');
    assert.equal(r.fake.log.transactions, 0, label);
  }
  assert.equal((await patch(ACTORS.admin, E.member, {})).body.error, EMPLOYEE_MUTATION_ERRORS.emptyProfile);
  const many = await patch(ACTORS.admin, E.member, { name: '', phone: 'x' });
  assert.deepEqual(Object.keys(many.body.fields).sort(), ['name', 'phone'], 'every invalid field is reported');
});

test('8.1i profile: valid edge values are accepted (null clears phone/avatar, https avatar, leading + phone)', () => {
  const v = validateProfile({ phone: '+1 (555) 010-2030', avatarUrl: 'https://cdn.example/a.png', designation: ' Lead ' });
  assert.ok(v.ok);
  assert.deepEqual(v.ok && v.patch, { phone: '+1 (555) 010-2030', avatarUrl: 'https://cdn.example/a.png', designation: 'Lead' });
  const c = validateProfile({ phone: null, avatarUrl: null });
  assert.deepEqual(c.ok && c.patch, { phone: null, avatarUrl: null });
});

test('8.1i profile: request hygiene: cross-site 403 before identity, 415, 413, malformed JSON 400, bad id 404', async () => {
  const cross = await patch('unauthenticated', E.member, { name: 'X' }, undefined, { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
  assert.equal(cross.status, 403);
  assert.equal((await patch(ACTORS.admin, E.member, null, undefined, { body: 'name=X', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await patch(ACTORS.admin, E.member, null, undefined, { body: JSON.stringify({ name: 'x'.repeat(3000) }) })).status, 413);
  assert.equal((await patch(ACTORS.admin, E.member, null, undefined, { body: '{ broken' })).status, 400);
  const bad = await patch(ACTORS.admin, 'not-a-uuid', { name: 'X' });
  assert.equal(bad.status, 404);
  assert.equal(bad.fake.log.transactions, 0);
  const missing = await patch(ACTORS.admin, randomUUID(), { name: 'X' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, EMPLOYEE_MUTATION_ERRORS.employeeNotFound);
});

test('8.1i profile: unauthenticated 401, outage 503 and every role without employees.manage 403, nothing touched', async () => {
  assert.equal((await patch('unauthenticated', E.member, { name: 'X' })).status, 401);
  assert.equal((await patch('unavailable', E.member, { name: 'X' })).status, 503);
  for (const name of ['director', 'manager', 'opsHead', 'employee']) {
    const r = await patch(ACTORS[name], E.member, { name: 'X' });
    assert.equal(r.status, 403, name);
    assert.equal(r.fake.log.transactions, 0, name);
  }
});

test('8.1i profile: a department-scoped employees.manage grant edits only inside its department (out of scope: 404, nothing written)', async () => {
  const inside = await patch(ACTORS.deptA, E.member, { designation: 'Senior Staff' });
  assert.equal(inside.status, 200);
  const outside = await patch(ACTORS.deptA, E.other, { designation: 'Senior Staff' });
  assert.ok([403, 404].includes(outside.status));
  assert.ok(untouched(outside.fake));
});

test('8.1i profile: Founder record: refused for ELEVATED_DIRECTOR, ADMIN and HR (403); the Founder edits their own', async () => {
  for (const name of ['elevated', 'admin', 'hr']) {
    const r = await patch(ACTORS[name], E.founder, { designation: 'Changed' });
    assert.equal(r.status, 403, name);
    assert.ok(untouched(r.fake));
    assert.equal(person(r.fake, E.founder).designation, 'Staff');
  }
  const own = await patch(ACTORS.founder, E.founder, { designation: 'Founder & CEO' });
  assert.equal(own.status, 200);
  assert.equal(own.fake.state.audits.length, 1);
});

test('8.1i profile: one transaction that locks the employee row; audit failure and concurrency abort roll back (503 / 409)', async () => {
  const ok = await patch(ACTORS.admin, E.member, { name: 'Locked' });
  assert.deepEqual(ok.fake.log.raw, ['employee:lock']);
  assert.equal(ok.fake.log.transactions, 1);

  const failing = createFakeDb();
  failing.hooks.failAudit = true;
  const r = await patch(ACTORS.admin, E.member, { name: 'Never' }, failing);
  assert.equal(r.status, 503);
  assert.equal(r.body.error, EMPLOYEE_MUTATION_ERRORS.unavailable);
  assert.equal(person(failing, E.member).name, 'Member');
  assert.equal(failing.state.audits.length, 0);

  const aborting = createFakeDb();
  aborting.hooks.abort = true;
  const c = await patch(ACTORS.admin, E.member, { name: 'Never' }, aborting);
  assert.equal(c.status, 409);
  assert.equal(person(aborting, E.member).name, 'Member');
  assert.equal(aborting.state.audits.length, 0);
});
