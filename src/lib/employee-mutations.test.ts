// Run: node --import tsx --test src/lib/employee-mutations.test.ts
// Milestones 8.1g/8.1h: employee transfer, deactivation, reactivation. Offline: identity and RBAC data feed the REAL 7C
// core; the in-memory database answers the tagged lock statements, models the database rule that refuses INACTIVE while
// roles/grants are active, rolls failed transactions back and can inject a concurrent change between the first read and
// the locks. A model of the transaction behaviour, NOT a PostgreSQL test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  deactivateEmployee,
  EMPLOYEE_MUTATION_ERRORS,
  handleDeactivateEmployee,
  handleReactivateEmployee,
  handleTransferEmployee,
  handleUpdateEmployeeProfile,
  reactivateEmployee,
  transferEmployee,
  type EmployeeDb,
  type EmployeeTx,
} from './employee-mutations';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';

const ORIGIN = 'http://localhost:3000';
const D = { a: randomUUID(), b: randomUUID(), off: randomUUID() };
const E = { founder: randomUUID(), head: randomUUID(), member: randomUUID(), other: randomUUID(), gone: randomUUID(), roled: randomUUID(), goneOff: randomUUID(), leave: randomUUID() };

// ---------- actors ----------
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
  finance: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }], holdings: [hold('finance.view', 'ORG', 'grant', null)] }),
  // employees.manage only for department A (an explicit department grant).
  deptA: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'employees.manage', departmentId: D.a }, { permission: 'employees.view', departmentId: D.a }] }),
  inconsistent: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.manage', 'ORG', 'role', 'ADMIN')] }),
};
const ALLOWED = ['founder', 'elevated', 'admin', 'hr'];
const DENIED = ['director', 'manager', 'opsHead', 'employee', 'finance'];

// ---------- in-memory database ----------
type Emp = { id: string; employeeId: string; name: string; email: string; avatarUrl: string | null; designation: string; role: string; status: string; joiningDate: Date; departmentId: string | null; reportingManagerId: string | null; authUserId: string | null };
type Dept = { id: string; name: string; isActive: boolean; headOfDepartmentId: string | null };
type Audit = { userId: string; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };
const emp = (id: string, name: string, dept: string | null, status = 'ACTIVE', manager: string | null = null): Emp => ({
  id, employeeId: `ML-${name.slice(0, 3).toUpperCase()}`, name, email: `${name.toLowerCase()}@x.example`, avatarUrl: null, designation: 'Staff',
  role: 'EMPLOYEE', status, joiningDate: new Date('2025-01-01T00:00:00Z'), departmentId: dept, reportingManagerId: manager, authUserId: randomUUID(),
});
const checkViolation = () => Object.assign(new Error('Raw query failed. Code: `23514`. rbac: revoke every active role and grant before ...'), { code: 'P2010', meta: { code: '23514' } });
const p2034 = () => Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' });

function createFakeDb() {
  const state = {
    employees: [
      emp(E.founder, 'Founder', null), emp(E.head, 'Head', D.a), emp(E.member, 'Member', D.a, 'ACTIVE', E.head), emp(E.other, 'Other', D.b),
      emp(E.gone, 'Gone', D.a, 'INACTIVE'), emp(E.roled, 'Roled', D.b), emp(E.goneOff, 'GoneOff', D.off, 'INACTIVE'), emp(E.leave, 'Leave', D.a, 'ON_LEAVE'),
    ],
    departments: [
      { id: D.a, name: 'Alpha', isActive: true, headOfDepartmentId: E.head },
      { id: D.b, name: 'Beta', isActive: true, headOfDepartmentId: null },
      { id: D.off, name: 'Off', isActive: false, headOfDepartmentId: null },
    ] as Dept[],
    founders: new Set<string>([E.founder]),
    activeAccess: new Set<string>([E.founder, E.roled]), // employees holding an unrevoked role or grant
    grants: [{ employeeId: E.member, departmentId: D.b }],
    audits: [] as Audit[],
  };
  const hooks: { beforeDepartmentLock?: () => void; beforeEmployeeLock?: () => void; failAudit?: boolean; abort?: boolean; guardRace?: boolean } = {};
  const log = { transactions: 0, raw: [] as string[] };
  const detail = (e: Emp) => {
    const d = state.departments.find((x) => x.id === e.departmentId);
    const m = state.employees.find((x) => x.id === e.reportingManagerId);
    return {
      id: e.id, employeeId: e.employeeId, name: e.name, email: e.email, avatarUrl: e.avatarUrl, designation: e.designation, role: e.role,
      status: e.status, joiningDate: e.joiningDate, departmentId: e.departmentId, department: d ? { id: d.id, name: d.name } : null,
      reportingManager: m ? { id: m.id, name: m.name, designation: m.designation, departmentId: m.departmentId } : null,
    };
  };
  const db: EmployeeDb = {
    $transaction: async (fn) => {
      log.transactions++;
      const undo: (() => void)[] = [];
      const set = <T extends object>(row: T, patch: Partial<T>) => { const before = { ...row }; Object.assign(row, patch); undo.push(() => Object.assign(row, before)); };
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join('?');
          const tag = sql.match(/\/\* ([a-z:-]+) \*\//)?.[1];
          log.raw.push(tag ?? sql);
          if (tag === 'employee:read') { const e = state.employees.find((x) => x.id === values[0]); return e ? [{ id: e.id, departmentId: e.departmentId }] : []; }
          if (tag === 'department:headed') return state.departments.filter((d) => d.headOfDepartmentId === values[0]).map((d) => ({ id: d.id }));
          if (tag === 'department:lock') {
            // A change committed BEFORE our department lock (it cannot commit after it: the rows are ours until we commit).
            if (hooks.beforeDepartmentLock) { const h = hooks.beforeDepartmentLock; hooks.beforeDepartmentLock = undefined; h(); }
          }
          if (tag === 'department:lock') return state.departments.filter((d) => (values[0] as string[]).includes(d.id)).map((d) => ({ id: d.id, isActive: d.isActive, headOfDepartmentId: d.headOfDepartmentId }));
          if (tag === 'employee:lock') {
            if (hooks.beforeEmployeeLock) { const h = hooks.beforeEmployeeLock; hooks.beforeEmployeeLock = undefined; h(); }
            const e = state.employees.find((x) => x.id === values[0]);
            return e ? [{ id: e.id, status: e.status, departmentId: e.departmentId, isFounder: state.founders.has(e.id) }] : [];
          }
          if (tag === 'employee:active-access') return [{ active: state.activeAccess.has(values[0] as string) }];
          throw new Error(`unexpected raw query: ${sql.slice(0, 60)}`);
        },
        employee: {
          update: async ({ where, data }: { where: { id: string }; data: Partial<Emp> }) => {
            const e = state.employees.find((x) => x.id === where.id)!;
            // The database rule (rbac_employee_guard): INACTIVE is refused while roles/grants are active.
            if (data.status === 'INACTIVE' && (state.activeAccess.has(e.id) || hooks.guardRace)) throw checkViolation();
            set(e, data);
            return { id: e.id };
          },
          findUniqueOrThrow: async ({ where }: { where: { id: string } }) => detail(state.employees.find((x) => x.id === where.id)!),
        },
        department: {
          update: async ({ where, data }: { where: { id: string }; data: Partial<Dept> }) => {
            const d = state.departments.find((x) => x.id === where.id)!;
            set(d, data);
            return { id: d.id };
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
        if (hooks.abort) { hooks.abort = false; throw p2034(); }
        return result;
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        throw error;
      }
    },
  };
  return { db, state, hooks, log };
}

// ---------- harness ----------
type Op = 'transfer' | 'deactivate' | 'reactivate';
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
const req = (path: string, method: string, { body, headers = {} }: Init = {}) =>
  new Request(`${ORIGIN}${path}`, { method, body, headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers } });

async function call(op: Op, who: Who, id: string, payload: unknown = undefined, fake = createFakeDb(), init: Init = {}) {
  const body = init.body ?? JSON.stringify(payload === undefined
    ? { reason: 'Approved lifecycle change' }
    : op === 'transfer' && payload !== null && typeof payload === 'object' && !Array.isArray(payload) && !('reason' in payload)
      ? { ...(payload as Record<string, unknown>), reason: 'Approved department move' } : payload);
  const authorize = authorizeAs(who);
  const response =
    op === 'transfer' ? await handleTransferEmployee(req(`/api/employees/${id}/department`, 'PATCH', { ...init, body }), id, { authorize, transfer: (c) => transferEmployee(fake.db, c) })
      : op === 'deactivate' ? await handleDeactivateEmployee(req(`/api/employees/${id}/deactivate`, 'POST', { ...init, body }), id, { authorize, deactivate: (c) => deactivateEmployee(fake.db, c) })
        : await handleReactivateEmployee(req(`/api/employees/${id}/reactivate`, 'POST', { ...init, body }), id, { authorize, reactivate: (c) => reactivateEmployee(fake.db, c) });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), fake };
}
const VALID: Record<Op, [string, unknown]> = { transfer: [E.member, { departmentId: D.b }], deactivate: [E.member, undefined], reactivate: [E.gone, undefined] };
const actions = (fake: ReturnType<typeof createFakeDb>) => fake.state.audits.map((a) => [a.action, a.entity, a.entityId, JSON.parse(a.details)]);
const dept = (fake: ReturnType<typeof createFakeDb>, id: string) => fake.state.departments.find((d) => d.id === id)!;
const person = (fake: ReturnType<typeof createFakeDb>, id: string) => fake.state.employees.find((e) => e.id === id)!;

// ========================= authorization (all operations) =========================

test('8.1g/h: unauthenticated 401, outage 503, cross-site 403 (before identity), and denied roles 403: nothing touched', async () => {
  for (const op of ['transfer', 'deactivate', 'reactivate'] as Op[]) {
    const [id, payload] = VALID[op];
    for (const [who, status] of [['unauthenticated', 401], ['unavailable', 503]] as const) {
      const r = await call(op, who, id, payload, undefined, { body: '{ broken' });
      assert.equal(r.status, status, `${op} ${who}`);
      assert.equal(r.cache, 'no-store');
      assert.equal(r.fake.log.transactions, 0);
    }
    assert.equal((await call(op, 'unauthenticated', id, payload, undefined, { headers: { origin: 'https://evil.example' } })).status, 403);
    for (const name of DENIED) {
      const r = await call(op, ACTORS[name], id, payload, undefined, { body: '{ broken' });
      assert.equal(r.status, 403, `${op} ${name}`);
      assert.equal(r.fake.log.transactions + r.fake.state.audits.length, 0);
    }
    assert.equal((await call(op, ACTORS.inconsistent, id, payload)).status, 500);
  }
});

test('8.1g/h: Founder, ELEVATED_DIRECTOR, Admin and HR (actual employees.manage ORG grants) succeed; the audit names the verified actor', async () => {
  for (const op of ['transfer', 'deactivate', 'reactivate'] as Op[]) {
    for (const name of ALLOWED) {
      const r = await call(op, ACTORS[name], VALID[op][0], VALID[op][1]);
      assert.equal(r.status, 200, `${op} ${name}: ${JSON.stringify(r.body)}`);
      assert.ok(r.fake.state.audits.length >= 1);
      assert.ok(r.fake.state.audits.every((a) => a.userId === ACTORS[name].actor.id));
    }
  }
});

test('8.1g/h: malformed id 404 with no query; unknown employee 404; record outside a department-scoped grant 404', async () => {
  for (const op of ['transfer', 'deactivate', 'reactivate'] as Op[]) {
    const payload = VALID[op][1];
    const bad = await call(op, ACTORS.founder, 'ML-E01', payload);
    assert.deepEqual([bad.status, bad.body, bad.fake.log.transactions], [404, { error: EMPLOYEE_MUTATION_ERRORS.employeeNotFound }, 0]);
    const missing = await call(op, ACTORS.founder, randomUUID(), payload);
    assert.deepEqual([missing.status, missing.body], [404, { error: EMPLOYEE_MUTATION_ERRORS.employeeNotFound }]);
    // deptA may manage department A only: Other (department B) looks exactly like a missing employee.
    const outside = await call(op, ACTORS.deptA, E.other, op === 'transfer' ? { departmentId: D.a } : payload);
    assert.deepEqual([outside.status, outside.body], [404, { error: EMPLOYEE_MUTATION_ERRORS.employeeNotFound }], op);
    assert.equal(outside.fake.state.audits.length, 0);
  }
});

test('8.1g/h: Founder-record protection: non-Founders cannot transfer, deactivate or reactivate the Founder', async () => {
  for (const name of ['elevated', 'admin', 'hr']) {
    const t = await call('transfer', ACTORS[name], E.founder, { departmentId: D.b });
    const d = await call('deactivate', ACTORS[name], E.founder);
    for (const r of [t, d]) {
      assert.equal(r.status, 403, name);
      assert.equal(r.fake.state.audits.length, 0);
    }
    assert.equal(t.fake.state.employees[0].departmentId, null);
  }
});

// ========================= transfer =========================

test('8.1g transfer: a member moves to an active destination; reporting lines, grants and other heads are untouched', async () => {
  const fake = createFakeDb();
  const r = await call('transfer', ACTORS.hr, E.member, { departmentId: D.b }, fake);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.department, { id: D.b, name: 'Beta' });
  assert.equal(person(fake, E.member).departmentId, D.b);
  assert.equal(person(fake, E.member).reportingManagerId, E.head, 'reporting line unchanged');
  assert.deepEqual(fake.state.grants, [{ employeeId: E.member, departmentId: D.b }], 'grants untouched');
  assert.equal(dept(fake, D.a).headOfDepartmentId, E.head, 'a non-head transfer leaves the source head alone');
  assert.equal(dept(fake, D.b).headOfDepartmentId, null, 'the destination head is never assigned automatically');
  assert.deepEqual(actions(fake), [['EMPLOYEE_TRANSFER', 'Employee', E.member, { before: { departmentId: D.a }, after: { departmentId: D.b }, reason: 'Approved department move' }]]);
  assert.deepEqual(Object.keys(r.body).sort(), ['avatarUrl', 'department', 'designation', 'email', 'employeeId', 'id', 'joiningDate', 'name', 'reportingManager', 'role', 'status']);
  assert.ok(!JSON.stringify(r.body).includes(person(fake, E.member).authUserId!));
});

test('8.1g transfer: moving the source head clears that head in the same transaction (audited); no replacement', async () => {
  const fake = createFakeDb();
  const r = await call('transfer', ACTORS.admin, E.head, { departmentId: D.b }, fake);
  assert.equal(r.status, 200);
  assert.equal(dept(fake, D.a).headOfDepartmentId, null);
  assert.equal(dept(fake, D.b).headOfDepartmentId, null);
  assert.deepEqual(actions(fake), [
    ['EMPLOYEE_TRANSFER', 'Employee', E.head, { before: { departmentId: D.a }, after: { departmentId: D.b }, reason: 'Approved department move' }],
    ['DEPARTMENT_HEAD_CLEAR', 'Department', D.a, { previousHeadId: E.head, newHeadId: null, reason: 'EMPLOYEE_TRANSFER' }],
  ]);
  const order = fake.log.raw.filter((t) => t === 'department:lock' || t === 'employee:lock');
  assert.deepEqual(order, ['department:lock', 'employee:lock'], 'departments are locked before the employee (same order as 8.1f)');
});

test('8.1g transfer: missing/invalid destination 400; unknown destination 404; inactive destination 409; same department is a no-op', async () => {
  for (const payload of [{}, { departmentId: null }, { departmentId: 'x' }, { departmentId: D.b, name: 'x' }, { departmentId: D.b, reportingManagerId: E.head }, { departmentId: D.b, status: 'INACTIVE' }]) {
    const r = await call('transfer', ACTORS.founder, E.member, payload);
    assert.equal(r.status, 400, JSON.stringify(payload));
    assert.equal(r.fake.log.transactions, 0);
  }
  const unknown = await call('transfer', ACTORS.founder, E.member, { departmentId: randomUUID() });
  assert.deepEqual([unknown.status, unknown.body], [404, { error: EMPLOYEE_MUTATION_ERRORS.departmentNotFound }]);
  const inactive = await call('transfer', ACTORS.founder, E.member, { departmentId: D.off });
  assert.deepEqual([inactive.status, inactive.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.destinationInactive }]);
  assert.equal(person(inactive.fake, E.member).departmentId, D.a);
  const same = await call('transfer', ACTORS.founder, E.member, { departmentId: D.a });
  assert.equal(same.status, 200);
  assert.equal(same.fake.state.audits.length, 0, 'no change, no audit row');
});

test('8.1g transfer: a department-scoped grant cannot move anyone out of its department (403 before any database access)', async () => {
  const out = await call('transfer', ACTORS.deptA, E.member, { departmentId: D.b });
  assert.deepEqual([out.status, out.body, out.fake.log.transactions], [403, { error: EMPLOYEE_MUTATION_ERRORS.destinationForbidden }, 0]);
  assert.equal(person(out.fake, E.member).departmentId, D.a);
});

test('8.1g transfer: concurrent changes are refused: destination deactivated, employee moved, or made head elsewhere before the locks', async () => {
  // [name, change, the moment it commits relative to our locks, expected status]
  const cases: Array<[string, (f: ReturnType<typeof createFakeDb>) => void, 'beforeDepartmentLock' | 'beforeEmployeeLock', number]> = [
    ['destination deactivated', (f) => { dept(f, D.b).isActive = false; }, 'beforeDepartmentLock', 409],
    ['employee moved concurrently', (f) => { person(f, E.member).departmentId = D.off; }, 'beforeDepartmentLock', 409],
    ['made head of another department concurrently', (f) => { dept(f, D.b).headOfDepartmentId = E.member; }, 'beforeEmployeeLock', 409],
  ];
  for (const [name, change, moment, status] of cases) {
    const fake = createFakeDb();
    fake.hooks[moment] = () => change(fake);
    const r = await call('transfer', ACTORS.founder, E.member, { departmentId: D.b }, fake);
    assert.equal(r.status, status, name);
    assert.equal(fake.state.audits.length, 0, name);
  }
});

test('8.1g transfer: an audit failure rolls back the transfer AND the head clear; a serialization abort is 409', async () => {
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await call('transfer', ACTORS.founder, E.head, { departmentId: D.b }, fake);
  assert.deepEqual([r.status, r.body], [503, { error: EMPLOYEE_MUTATION_ERRORS.unavailable }]);
  assert.equal(person(fake, E.head).departmentId, D.a);
  assert.equal(dept(fake, D.a).headOfDepartmentId, E.head, 'head clear rolled back too');
  const aborted = createFakeDb();
  aborted.hooks.abort = true;
  const a = await call('transfer', ACTORS.founder, E.head, { departmentId: D.b }, aborted);
  assert.deepEqual([a.status, a.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.conflict }]);
  assert.equal(dept(aborted, D.a).headOfDepartmentId, E.head);
});

// ========================= deactivation =========================

test('8.1h deactivate: status INACTIVE only (no delete, Auth link kept); a non-head leaves heads alone', async () => {
  const fake = createFakeDb();
  const before = person(fake, E.member).authUserId;
  const r = await call('deactivate', ACTORS.hr, E.member, undefined, fake);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'INACTIVE');
  assert.equal(fake.state.employees.length, 8, 'nothing deleted');
  assert.equal(person(fake, E.member).authUserId, before, 'Auth link untouched');
  assert.equal(dept(fake, D.a).headOfDepartmentId, E.head);
  assert.deepEqual(actions(fake), [['EMPLOYEE_DEACTIVATE', 'Employee', E.member, { before: { status: 'ACTIVE' }, after: { status: 'INACTIVE' }, reason: 'Approved lifecycle change' }]]);
});

test('8.1h deactivate: a department head is cleared in the same transaction (audited); no replacement', async () => {
  const fake = createFakeDb();
  const r = await call('deactivate', ACTORS.admin, E.head, undefined, fake);
  assert.equal(r.status, 200);
  assert.equal(dept(fake, D.a).headOfDepartmentId, null);
  assert.deepEqual(actions(fake).map((a) => a[0]), ['EMPLOYEE_DEACTIVATE', 'DEPARTMENT_HEAD_CLEAR']);
  assert.deepEqual(actions(fake)[1], ['DEPARTMENT_HEAD_CLEAR', 'Department', D.a, { previousHeadId: E.head, newHeadId: null, reason: 'EMPLOYEE_DEACTIVATE' }]);
});

test('8.1h deactivate: already inactive is a no-op; active roles/grants 409; self 409; audit failure rolls back everything', async () => {
  const noop = await call('deactivate', ACTORS.founder, E.gone);
  assert.deepEqual([noop.status, noop.fake.state.audits.length], [200, 0]);
  const roled = await call('deactivate', ACTORS.founder, E.roled);
  assert.deepEqual([roled.status, roled.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.hasActiveAccess }]);
  assert.equal(person(roled.fake, E.roled).status, 'ACTIVE');
  const self = await call('deactivate', ACTORS.hr, ACTORS.hr.actor.id);
  assert.equal(self.status, 404, 'the HR actor is not an employee row in this fixture: it looks like any unknown id');
  const founderSelf = await call('deactivate', ACTORS.founder, E.founder);
  assert.deepEqual([founderSelf.status, founderSelf.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.selfDeactivation }]);
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await call('deactivate', ACTORS.founder, E.head, undefined, fake);
  assert.equal(r.status, 503);
  assert.equal(person(fake, E.head).status, 'ACTIVE');
  assert.equal(dept(fake, D.a).headOfDepartmentId, E.head);
});

test('8.1h deactivate: a role granted concurrently is still caught by the database rule (409, nothing written)', async () => {
  const fake = createFakeDb();
  fake.hooks.guardRace = true;
  const r = await call('deactivate', ACTORS.founder, E.member, undefined, fake);
  assert.deepEqual([r.status, r.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.hasActiveAccess }]);
  assert.equal(person(fake, E.member).status, 'ACTIVE');
  assert.equal(fake.state.audits.length, 0);
});

test('8.1h deactivate: a head assignment committed concurrently (before the locks) is detected: 409 instead of a stale head', async () => {
  const fake = createFakeDb();
  fake.hooks.beforeEmployeeLock = () => { dept(fake, D.b).headOfDepartmentId = E.member; };
  const r = await call('deactivate', ACTORS.founder, E.member, undefined, fake);
  assert.deepEqual([r.status, r.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.conflict }]);
  assert.equal(person(fake, E.member).status, 'ACTIVE');
});

// ========================= reactivation =========================

test('8.1h reactivate: INACTIVE -> ACTIVE only; head, grants, reporting lines and Auth link are not restored or changed', async () => {
  const fake = createFakeDb();
  const r = await call('reactivate', ACTORS.elevated, E.gone, undefined, fake);
  assert.equal(r.status, 200);
  assert.equal(person(fake, E.gone).status, 'ACTIVE');
  assert.ok(fake.state.departments.every((d) => d.headOfDepartmentId !== E.gone), 'no head restored');
  assert.deepEqual(fake.state.grants, [{ employeeId: E.member, departmentId: D.b }]);
  assert.deepEqual(actions(fake), [['EMPLOYEE_REACTIVATE', 'Employee', E.gone, { before: { status: 'INACTIVE' }, after: { status: 'ACTIVE' }, reason: 'Approved lifecycle change' }]]);
});

test('8.1h reactivate: already active no-op; ON_LEAVE 409; inactive department 409 (never reactivated); audit failure rolls back', async () => {
  const active = await call('reactivate', ACTORS.founder, E.member);
  assert.deepEqual([active.status, active.fake.state.audits.length], [200, 0]);
  const leave = await call('reactivate', ACTORS.founder, E.leave);
  assert.deepEqual([leave.status, leave.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.invalidTransition }]);
  const off = await call('reactivate', ACTORS.founder, E.goneOff);
  assert.deepEqual([off.status, off.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.departmentInactive }]);
  assert.equal(dept(off.fake, D.off).isActive, false, 'the department is never reactivated');
  assert.equal(person(off.fake, E.goneOff).status, 'INACTIVE');
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await call('reactivate', ACTORS.founder, E.gone, undefined, fake);
  assert.equal(r.status, 503);
  assert.equal(person(fake, E.gone).status, 'INACTIVE');
});

test('8.1h reactivate: a department deactivated just before our department lock blocks reactivation into it (409)', async () => {
  const fake = createFakeDb();
  // The department deactivation commits first; our transaction then reads the department row under its lock and refuses.
  fake.hooks.beforeDepartmentLock = () => { dept(fake, D.a).isActive = false; };
  const r = await call('reactivate', ACTORS.founder, E.gone, undefined, fake);
  assert.deepEqual([r.status, r.body], [409, { error: EMPLOYEE_MUTATION_ERRORS.departmentInactive }]);
  assert.equal(person(fake, E.gone).status, 'INACTIVE');
  assert.equal(fake.state.audits.length, 0);
});

// ========================= request hygiene and leaks =========================

test('8.1g/h: lifecycle bodies require reasons; transfer body hygiene: 415, 413, bad JSON; never leaks database text', async () => {
  for (const op of ['deactivate', 'reactivate'] as Op[]) {
    const id = VALID[op][0];
    assert.equal((await call(op, ACTORS.founder, id, { reason: 'Approved lifecycle action' })).status, 200);
    for (const payload of [{ status: 'INACTIVE' }, { reason: 'x' }, {}, [], 'x']) assert.equal((await call(op, ACTORS.founder, id, payload)).status, 400, `${op} ${JSON.stringify(payload)}`);
    assert.equal((await call(op, ACTORS.founder, id, undefined, undefined, { body: '{"a":' })).status, 400);
  }
  assert.equal((await call('transfer', ACTORS.founder, E.member, { departmentId: D.b, reason: 'Approved move' }, undefined, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call('transfer', ACTORS.founder, E.member, { departmentId: D.b, reason: 'Approved move', pad: 'x'.repeat(3000) })).status, 413);
  assert.equal((await call('transfer', ACTORS.founder, E.member, { departmentId: D.b, reason: ' ' })).status, 400, 'a transfer needs a meaningful reason');
  const leaky = new Error('relation "Employee" password authentication failed\n    at x (/srv/a.ts:1:1)');
  const throwing: EmployeeDb = { $transaction: async () => { throw leaky; } };
  for (const [op, run] of [
    ['transfer', () => handleTransferEmployee(req('/x', 'PATCH', { body: JSON.stringify({ departmentId: D.b, reason: 'Approved move' }) }), E.member, { authorize: authorizeAs(ACTORS.founder), transfer: (c) => transferEmployee(throwing, c) })],
    ['deactivate', () => handleDeactivateEmployee(req('/x', 'POST', { body: JSON.stringify({ reason: 'Approved change' }) }), E.member, { authorize: authorizeAs(ACTORS.founder), deactivate: (c) => deactivateEmployee(throwing, c) })],
    ['reactivate', () => handleReactivateEmployee(req('/x', 'POST', { body: JSON.stringify({ reason: 'Approved change' }) }), E.gone, { authorize: authorizeAs(ACTORS.founder), reactivate: (c) => reactivateEmployee(throwing, c) })],
  ] as const) {
    const response = await run();
    assert.equal(response.status, 503, op);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), JSON.stringify({ error: EMPLOYEE_MUTATION_ERRORS.unavailable }));
  }
});

test('8.1g/h: defence in depth: a context without employees.manage is refused (403) even if the wiring forgot to require it', async () => {
  const { loadActorContext } = await import('./authz-core');
  const lax = async () => loadActorContext(ACTORS.director.actor.id, ACTORS.director); // holds employees.view only
  const fake = createFakeDb();
  const responses = [
    await handleTransferEmployee(req('/x', 'PATCH', { body: '{ broken' }), E.member, { authorize: lax, transfer: (c) => transferEmployee(fake.db, c) }),
    await handleDeactivateEmployee(req('/x', 'POST', { body: '{ broken' }), E.member, { authorize: lax, deactivate: (c) => deactivateEmployee(fake.db, c) }),
    await handleReactivateEmployee(req('/x', 'POST', { body: '{ broken' }), E.gone, { authorize: lax, reactivate: (c) => reactivateEmployee(fake.db, c) }),
  ];
  for (const response of responses) assert.equal(response.status, 403);
  assert.equal(fake.log.transactions, 0);
});

test('8.1i: transfer is authorized with the dedicated transfer operation (not profile_update); Founder target still 403', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('./employee-mutations.ts', import.meta.url), 'utf8');
  const handler = source.slice(source.indexOf('export async function handleTransferEmployee'), source.indexOf('export interface DeactivateDeps'));
  assert.match(handler, /targetCheck\(ctx, 'transfer'\)/);
  assert.doesNotMatch(handler, /'profile_update'/);
  for (const name of ['elevated', 'admin', 'hr']) {
    const r = await call('transfer', ACTORS[name], E.founder, { departmentId: D.b });
    assert.equal(r.status, 403, name);
    assert.equal(r.fake.state.audits.length, 0);
    assert.equal(person(r.fake, E.founder).departmentId, null);
  }
  assert.equal((await call('transfer', ACTORS.founder, E.founder, { departmentId: D.b })).status, 200);
});

test('ordinary employee profile editing rejects email changes for every employees.manage holder', async () => {
  let updateCalled = false;
  const response = await handleUpdateEmployeeProfile(req(`/api/employees/${E.member}`, 'PATCH', {
    body: JSON.stringify({ email: 'new-address@example.test' }),
  }), E.member, {
    authorize: authorizeAs(ACTORS.founder),
    update: async () => { updateCalled = true; return { ok: true, employee: {} as never, changed: true }; },
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: EMPLOYEE_MUTATION_ERRORS.invalidFields, fields: ['email'] });
  assert.equal(updateCalled, false);
});
