// Run: node --import tsx --test src/lib/department-mutations-ops.test.ts
// Milestones 8.1f-2/3/4: PATCH /api/departments/[id], /[id]/head and /[id]/status. Offline: identity and RBAC data feed
// the REAL 7C core (authorizePermission). The in-memory database answers the handlers' row-lock statements, enforces the
// unique department name (P2002), rolls a failed transaction back, records the requested isolation level, and can
// simulate a concurrent change (a committed change seen when the lock is acquired) or a concurrency abort (P2034).
// This is a model of the transaction behaviour, NOT a PostgreSQL test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DEPARTMENT_MUTATION_ERRORS,
  handleSetDepartmentHead,
  handleSetDepartmentStatus,
  handleUpdateDepartment,
  setDepartmentHead,
  setDepartmentStatus,
  updateDepartmentMetadata,
  type DepartmentDb,
  type DepartmentTx,
} from './department-mutations';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';

const ORIGIN = 'http://localhost:3000';
const D = { sales: randomUUID(), tech: randomUUID(), empty: randomUUID() };
const E = { alice: randomUUID(), bob: randomUUID(), carol: randomUUID(), gone: randomUUID(), founder: randomUUID() };

// ---------- actors (as authz-data.ts would load them) ----------
const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const orgSet = (code: string, source: RawHolding['source'] = 'role') =>
  [hold('departments.manage', 'ORG', source, code), hold('employees.view', 'ORG', source, code)];
const ACTORS: Record<string, RawActorData> = {
  founder: actor(E.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: orgSet('FOUNDER') }),
  elevated: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }], holdings: orgSet('ELEVATED_DIRECTOR', 'bundle') }),
  admin: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: orgSet('ADMIN') }),
  hr: actor(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.manage', 'ORG', 'role', 'HR'), hold('employees.view', 'ORG', 'role', 'HR')] }),
  director: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')] }),
  manager: actor(randomUUID(), { roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')] }),
  opsHead: actor(randomUUID(), { roles: [{ code: 'OPERATIONS_HEAD', isProtected: false }], holdings: [hold('leave.view', 'ORG', 'role', 'OPERATIONS_HEAD')] }),
  employee: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE')] }),
  finance: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }], holdings: [hold('finance.view', 'ORG', 'grant', null)] }),
  manageOwn: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.manage', 'OWN', 'role', 'EMPLOYEE')] }),
  manageGrantOnly: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'departments.manage', departmentId: D.sales }] }),
  inconsistent: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.manage', 'ORG', 'role', 'ADMIN')] }),
  // departments.manage at ORG but employees.view only OWN: may manage departments, may not see other employees.
  manageNarrowView: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [hold('departments.manage', 'ORG', 'role', 'ADMIN'), hold('employees.view', 'OWN', 'role', 'ADMIN')] }),
};
const DENIED = ['hr', 'director', 'manager', 'opsHead', 'employee', 'finance', 'manageOwn', 'manageGrantOnly'];
const ALLOWED = ['founder', 'elevated', 'admin'];

// ---------- in-memory database ----------
type Dept = { id: string; name: string; code: string; description: string | null; isActive: boolean; headOfDepartmentId: string | null };
type Emp = { id: string; name: string; designation: string; status: string; departmentId: string | null; reportingManagerId: string | null; email: string };
type Audit = { userId: string; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };
const p2002 = () => Object.assign(new Error('Unique constraint failed on the fields: (`name`)'), { code: 'P2002' });
const p2034 = () => Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' });

function createFakeDb() {
  const state = {
    departments: [
      { id: D.sales, name: 'Sales', code: 'SALES', description: 'Sales team', isActive: true, headOfDepartmentId: E.alice },
      { id: D.tech, name: 'Tech', code: 'TECH', description: null, isActive: true, headOfDepartmentId: null },
      { id: D.empty, name: 'Empty', code: 'EMPTY', description: null, isActive: true, headOfDepartmentId: null },
    ] as Dept[],
    employees: [
      { id: E.alice, name: 'Alice', designation: 'Lead', status: 'ACTIVE', departmentId: D.sales, reportingManagerId: null, email: 'alice@x.example' },
      { id: E.bob, name: 'Bob', designation: 'Rep', status: 'ACTIVE', departmentId: D.sales, reportingManagerId: E.alice, email: 'bob@x.example' },
      { id: E.carol, name: 'Carol', designation: 'Dev', status: 'ACTIVE', departmentId: D.tech, reportingManagerId: null, email: 'carol@x.example' },
      { id: E.gone, name: 'Gone', designation: 'Dev', status: 'INACTIVE', departmentId: D.tech, reportingManagerId: E.carol, email: 'gone@x.example' },
    ] as Emp[],
    grants: [{ departmentId: D.empty, employeeId: E.bob }],
    tasks: [{ id: 't1', departmentId: D.empty }],
    salesTargets: [{ id: 's1', departmentId: D.empty }],
    audits: [] as Audit[],
  };
  const hooks: { beforeCandidateLock?: () => void; afterBody?: 'abort'; failAudit?: boolean; failUpdate?: boolean } = {};
  const log = { transactions: 0, isolation: [] as unknown[], raw: [] as string[] };
  const headView = (d: Dept) => {
    const h = state.employees.find((e) => e.id === d.headOfDepartmentId);
    return h ? { id: h.id, name: h.name, designation: h.designation, departmentId: h.departmentId } : null;
  };
  const view = (d: Dept) => ({ id: d.id, name: d.name, code: d.code, description: d.description, isActive: d.isActive, headOfDepartment: headView(d) });

  const db: DepartmentDb = {
    $transaction: async (fn, options) => {
      log.transactions++;
      log.isolation.push(options?.isolationLevel);
      const undo: (() => void)[] = [];
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join('?');
          log.raw.push(sql);
          if (sql.includes('FROM public."Department"') && sql.includes('FOR UPDATE')) {
            const d = state.departments.find((x) => x.id === values[0]);
            return d ? [{ ...d }] : [];
          }
          if (sql.includes('FOR SHARE')) {
            if (hooks.beforeCandidateLock) { const h = hooks.beforeCandidateLock; hooks.beforeCandidateLock = undefined; h(); }
            const e = state.employees.find((x) => x.id === values[0]);
            return e ? [{ id: e.id, status: e.status, departmentId: e.departmentId }] : [];
          }
          if (sql.includes('count(*)')) return [{ n: state.employees.filter((e) => e.departmentId === values[0] && e.status === 'ACTIVE').length }];
          throw new Error(`unexpected raw query: ${sql}`);
        },
        department: {
          update: async ({ where, data }: { where: { id: string }; data: Partial<Dept> }) => {
            if (hooks.failUpdate) throw new Error('could not connect to server at db.internal:5432');
            const d = state.departments.find((x) => x.id === where.id)!;
            if (data.name !== undefined && state.departments.some((x) => x !== d && x.name === data.name)) throw p2002();
            const before = { ...d };
            Object.assign(d, data);
            undo.push(() => Object.assign(d, before));
            return view(d);
          },
          findUniqueOrThrow: async ({ where }: { where: { id: string } }) => view(state.departments.find((x) => x.id === where.id)!),
        },
        auditLog: {
          create: async ({ data }: { data: Audit }) => {
            if (hooks.failAudit) throw new Error('audit insert failed');
            state.audits.push(data);
            undo.push(() => state.audits.splice(state.audits.indexOf(data), 1));
            return data;
          },
        },
      } as unknown as DepartmentTx;
      try {
        const result = await fn(tx);
        if (hooks.afterBody === 'abort') { hooks.afterBody = undefined; throw p2034(); } // the commit is refused (SSI)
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
type Init = { body?: string; headers?: Record<string, string> };
const req = (path: string, { body, headers = {} }: Init = {}) =>
  new Request(`${ORIGIN}${path}`, { method: 'PATCH', body, headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers } });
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
    'departments.manage',
  );

type Op = 'metadata' | 'head' | 'status';
async function call(op: Op, who: Who, id: string, payload: unknown, fake = createFakeDb(), init: Init = {}) {
  const body = init.body ?? JSON.stringify(payload);
  const authorize = authorizeAs(who);
  const response =
    op === 'metadata' ? await handleUpdateDepartment(req(`/api/departments/${id}`, { ...init, body }), id, { authorize, update: (c) => updateDepartmentMetadata(fake.db, c) })
      : op === 'head' ? await handleSetDepartmentHead(req(`/api/departments/${id}/head`, { ...init, body }), id, { authorize, setHead: (c) => setDepartmentHead(fake.db, c) })
        : await handleSetDepartmentStatus(req(`/api/departments/${id}/status`, { ...init, body }), id, { authorize, setStatus: (c) => setDepartmentStatus(fake.db, c) });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), fake };
}
const VALID: Record<Op, [string, unknown]> = {
  metadata: [D.tech, { name: 'Technology' }],
  head: [D.tech, { headOfDepartmentId: E.carol }],
  status: [D.empty, { isActive: false }],
};
const snapshot = (fake: ReturnType<typeof createFakeDb>) => JSON.stringify({ e: fake.state.employees, g: fake.state.grants, t: fake.state.tasks, s: fake.state.salesTargets });

// ========================= authorization (all three operations) =========================

test('8.1f-2/3/4: unauthenticated 401 and identity outage 503 for every operation, before anything is read', async () => {
  for (const op of ['metadata', 'head', 'status'] as Op[]) {
    for (const [who, status] of [['unauthenticated', 401], ['unavailable', 503]] as const) {
      const r = await call(op, who, VALID[op][0], VALID[op][1], undefined, { body: '{ broken' });
      assert.equal(r.status, status, `${op} ${who}`);
      assert.equal(r.cache, 'no-store');
      assert.equal(r.fake.log.transactions, 0);
    }
  }
});

test('8.1f-2/3/4: HR, Director, Manager, Operations Head, Employee, Finance, OWN-only and department-grant-only are denied (403)', async () => {
  for (const op of ['metadata', 'head', 'status'] as Op[]) {
    for (const name of DENIED) {
      const r = await call(op, ACTORS[name], VALID[op][0], VALID[op][1], undefined, { body: '{ broken' });
      assert.equal(r.status, 403, `${op} ${name}`);
      assert.equal(r.cache, 'no-store');
      assert.equal(r.fake.log.transactions + r.fake.state.audits.length, 0, `${op} ${name}: nothing touched`);
    }
    const bad = await call(op, ACTORS.inconsistent, VALID[op][0], VALID[op][1]);
    assert.equal(bad.status, 500, `${op}: inconsistent RBAC fails closed`);
    assert.equal(bad.fake.log.transactions, 0);
  }
});

test('8.1f-2/3/4: Founder, ELEVATED_DIRECTOR and Admin (actual ORG grants) succeed; the audit names the verified actor', async () => {
  for (const op of ['metadata', 'head', 'status'] as Op[]) {
    for (const name of ALLOWED) {
      const r = await call(op, ACTORS[name], VALID[op][0], VALID[op][1]);
      assert.equal(r.status, 200, `${op} ${name}: ${JSON.stringify(r.body)}`);
      assert.equal(r.fake.state.audits.length, 1);
      assert.equal(r.fake.state.audits[0].userId, ACTORS[name].actor.id);
    }
  }
});

test('8.1f-2/3/4: shared request hygiene: cross-site 403 (before identity), 415, 413, bad JSON 400, invalid route id 404 with no query', async () => {
  for (const op of ['metadata', 'head', 'status'] as Op[]) {
    const [id, payload] = VALID[op];
    for (const headers of [{ origin: 'https://evil.example' }, { origin: ORIGIN, 'sec-fetch-site': 'cross-site' }] as Record<string, string>[]) {
      const r = await call(op, 'unauthenticated', id, payload, undefined, { headers });
      assert.equal(r.status, 403, `${op} cross-site is refused before identity (not 401)`);
    }
    assert.equal((await call(op, ACTORS.founder, id, payload, undefined, { headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await call(op, ACTORS.founder, id, { pad: 'x'.repeat(5000) })).status, 413);
    assert.equal((await call(op, ACTORS.founder, id, null, undefined, { body: '{"x":' })).status, 400);
    for (const bad of ['not-a-uuid', '../x', `${id}' OR '1'='1`]) {
      const r = await call(op, ACTORS.founder, bad, payload);
      assert.equal(r.status, 404, `${op} ${bad}`);
      assert.equal(r.cache, 'no-store');
      assert.equal(r.fake.log.transactions, 0, 'a malformed id never reaches the database');
    }
    const missing = await call(op, ACTORS.founder, randomUUID(), payload);
    assert.deepEqual([missing.status, missing.body], [404, { error: DEPARTMENT_MUTATION_ERRORS.departmentNotFound }]);
    assert.equal(missing.fake.state.audits.length, 0);
  }
});

// ========================= 8.1f-2 metadata =========================

test('8.1f-2: name and description updates (trimmed; description null/empty stores none) return the allowlist', async () => {
  const r = await call('metadata', ACTORS.founder, D.sales, { name: '  Sales & BD  ', description: '  New text  ' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['code', 'description', 'headOfDepartment', 'id', 'isActive', 'name']);
  assert.deepEqual([r.body.name, r.body.description, r.body.code], ['Sales & BD', 'New text', 'SALES']);
  for (const d of [null, '', '   ']) {
    const n = await call('metadata', ACTORS.founder, D.sales, { description: d });
    assert.equal(n.status, 200);
    assert.equal(n.body.description, null);
  }
  const nameOnly = await call('metadata', ACTORS.founder, D.sales, { name: 'Renamed' });
  assert.equal(nameOnly.fake.state.departments[0].description, 'Sales team', 'an omitted field is unchanged');
});

test('8.1f-2: empty patch, unknown, protected, code, id, status and head fields are rejected with no write', async () => {
  const fake = createFakeDb();
  assert.deepEqual((await call('metadata', ACTORS.founder, D.sales, {}, fake)).body, { error: DEPARTMENT_MUTATION_ERRORS.emptyPatch });
  for (const extra of [{ code: 'NEW' }, { id: D.tech }, { isActive: false }, { headOfDepartmentId: E.bob }, { createdAt: 'x' }, { updatedAt: 'x' }, { employees: [] }, { accessGrants: [] }, { departmentId: D.tech }, { role: 'X' }, { extra: 1 }]) {
    const r = await call('metadata', ACTORS.founder, D.sales, { name: 'Ok', ...extra }, fake);
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.deepEqual(r.body.fields, Object.keys(extra));
  }
  for (const bad of [{ name: '' }, { name: '   ' }, { name: 5 }, { name: null }, { name: 'x'.repeat(101) }, { name: 'a\u0000b' }, { description: 5 }, { description: 'x'.repeat(501) }]) {
    const r = await call('metadata', ACTORS.founder, D.sales, bad, fake);
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60));
    assert.ok(r.body.fields);
  }
  assert.equal(fake.log.transactions, 0);
  assert.equal(fake.state.audits.length, 0);
  assert.equal(fake.state.departments[0].name, 'Sales');
});

test('8.1f-2: duplicate name (and a concurrent unique violation) return 409; the audit holds before/after of changed fields only', async () => {
  const dup = await call('metadata', ACTORS.admin, D.sales, { name: 'Tech' });
  assert.deepEqual([dup.status, dup.body], [409, { error: DEPARTMENT_MUTATION_ERRORS.duplicateName }]);
  assert.equal(dup.fake.state.audits.length, 0);
  assert.equal(dup.fake.state.departments[0].name, 'Sales');

  const fake = createFakeDb();
  const r = await call('metadata', ACTORS.admin, D.sales, { name: 'Sales', description: 'Changed' }, fake);
  assert.equal(r.status, 200);
  const audit = fake.state.audits[0];
  assert.deepEqual({ ...audit, details: JSON.parse(audit.details) }, {
    userId: ACTORS.admin.actor.id, action: 'DEPARTMENT_UPDATE', entity: 'Department', entityId: D.sales, ipAddress: null,
    details: { before: { description: 'Sales team' }, after: { description: 'Changed' } }, // the unchanged name is not recorded
  });
  const noop = await call('metadata', ACTORS.admin, D.sales, { name: 'Sales' });
  assert.equal(noop.status, 200);
  assert.equal(noop.fake.state.audits.length, 0, 'no change, no audit row');
});

test('8.1f-2: an audit failure rolls the update back (503); a database failure is a fixed 503 with no leaked text', async () => {
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await call('metadata', ACTORS.founder, D.sales, { name: 'Rolled Back' }, fake);
  assert.deepEqual([r.status, r.body], [503, { error: DEPARTMENT_MUTATION_ERRORS.unavailable }]);
  assert.equal(fake.state.departments[0].name, 'Sales');
  assert.equal(fake.state.audits.length, 0);
  const down = createFakeDb();
  down.hooks.failUpdate = true;
  const d = await call('metadata', ACTORS.founder, D.sales, { name: 'X' }, down);
  assert.deepEqual([d.status, d.body], [503, { error: DEPARTMENT_MUTATION_ERRORS.unavailable }]);
  assert.ok(!JSON.stringify(d.body).includes('db.internal') && !JSON.stringify(d.body).includes('connect'));
});

// ========================= 8.1f-3 head =========================

test('8.1f-3: an ACTIVE, visible member becomes head; explicit null clears; no employee is changed or made a member', async () => {
  const fake = createFakeDb();
  const before = snapshot(fake);
  const assign = await call('head', ACTORS.founder, D.tech, { headOfDepartmentId: E.carol }, fake);
  assert.equal(assign.status, 200);
  assert.deepEqual(assign.body.headOfDepartment, { id: E.carol, name: 'Carol', designation: 'Dev' });
  const clear = await call('head', ACTORS.founder, D.sales, { headOfDepartmentId: null }, fake);
  assert.equal(clear.status, 200);
  assert.equal(clear.body.headOfDepartment, null);
  assert.equal(snapshot(fake), before, 'employees, grants, tasks and targets untouched');
  assert.deepEqual(fake.state.audits.map((a) => [a.action, JSON.parse(a.details)]), [
    ['DEPARTMENT_HEAD_ASSIGN', { previousHeadId: null, newHeadId: E.carol }],
    ['DEPARTMENT_HEAD_CLEAR', { previousHeadId: E.alice, newHeadId: null }],
  ]);
  assert.ok(fake.log.raw.some((s) => s.includes('FOR SHARE')), 'the candidate row is share-locked');
});

test('8.1f-3: missing field, invalid UUID and unknown fields are rejected; an omitted field never clears', async () => {
  const fake = createFakeDb();
  for (const payload of [{}, { headOfDepartmentId: 'nope' }, { headOfDepartmentId: 5 }, { headOfDepartmentId: E.carol, name: 'x' }, { head: E.carol }]) {
    const r = await call('head', ACTORS.founder, D.sales, payload, fake);
    assert.equal(r.status, 400, JSON.stringify(payload));
  }
  assert.equal(fake.state.departments[0].headOfDepartmentId, E.alice, 'still the original head');
  assert.equal(fake.log.transactions + fake.state.audits.length, 0);
});

test('8.1f-3: nonexistent and invisible employees give the same 404; inactive or other-department give 409; none write', async () => {
  const fake = createFakeDb();
  const missing = await call('head', ACTORS.founder, D.sales, { headOfDepartmentId: randomUUID() }, fake);
  const invisible = await call('head', ACTORS.manageNarrowView, D.sales, { headOfDepartmentId: E.bob }, fake); // Bob exists, but not visible
  for (const r of [missing, invisible]) assert.deepEqual([r.status, r.body], [404, { error: DEPARTMENT_MUTATION_ERRORS.employeeNotFound }]);
  const inactive = await call('head', ACTORS.founder, D.tech, { headOfDepartmentId: E.gone }, fake);
  const otherDept = await call('head', ACTORS.founder, D.tech, { headOfDepartmentId: E.bob }, fake);
  for (const r of [inactive, otherDept]) assert.deepEqual([r.status, r.body], [409, { error: DEPARTMENT_MUTATION_ERRORS.headIneligible }]);
  assert.equal(fake.state.departments[1].headOfDepartmentId, null);
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-3: a candidate who becomes inactive or is moved before the lock is acquired is refused (re-checked inside the transaction)', async () => {
  for (const change of [(e: Emp) => { e.status = 'INACTIVE'; }, (e: Emp) => { e.departmentId = D.sales; }]) {
    const fake = createFakeDb();
    fake.hooks.beforeCandidateLock = () => change(fake.state.employees.find((e) => e.id === E.carol)!);
    const r = await call('head', ACTORS.founder, D.tech, { headOfDepartmentId: E.carol }, fake);
    assert.equal(r.status, 409);
    assert.equal(fake.state.departments[1].headOfDepartmentId, null);
    assert.equal(fake.state.audits.length, 0);
  }
});

test('8.1f-3: the response head is shown only when visible; audit failure rolls back; database failure is a fixed 503', async () => {
  // A narrow-view actor clears a head: the response shows no employee data at all.
  const narrow = await call('head', ACTORS.manageNarrowView, D.sales, { headOfDepartmentId: null });
  assert.equal(narrow.status, 200);
  assert.ok(!JSON.stringify(narrow.body).includes('Alice') && !JSON.stringify(narrow.body).includes(E.alice));
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await call('head', ACTORS.founder, D.tech, { headOfDepartmentId: E.carol }, fake);
  assert.deepEqual([r.status, r.body], [503, { error: DEPARTMENT_MUTATION_ERRORS.unavailable }]);
  assert.equal(fake.state.departments[1].headOfDepartmentId, null);
  assert.equal(fake.state.audits.length, 0);
});

// ========================= 8.1f-4 status =========================

test('8.1f-4: a department with no ACTIVE employees deactivates (inactive members do not block) and nothing else changes', async () => {
  const fake = createFakeDb();
  fake.state.employees.find((e) => e.id === E.carol)!.status = 'INACTIVE'; // Tech now has only inactive members
  const before = snapshot(fake);
  for (const id of [D.empty, D.tech]) {
    const r = await call('status', ACTORS.admin, id, { isActive: false }, fake);
    assert.equal(r.status, 200);
    assert.equal(r.body.isActive, false);
  }
  assert.equal(snapshot(fake), before, 'membership, reporting lines, grants, tasks and targets untouched');
  assert.equal(fake.state.departments[1].headOfDepartmentId, null);
  assert.deepEqual(fake.log.isolation.filter(Boolean), [], 'status changes run READ COMMITTED (default): a SERIALIZABLE snapshot predates the lock wait (8.1k)');
  assert.deepEqual(fake.state.audits.map((a) => [a.action, JSON.parse(a.details)]), [
    ['DEPARTMENT_DEACTIVATE', { before: { isActive: true }, after: { isActive: false } }],
    ['DEPARTMENT_DEACTIVATE', { before: { isActive: true }, after: { isActive: false } }],
  ]);
});

test('8.1f-4: one or several ACTIVE employees block deactivation with 409 and no change', async () => {
  for (const id of [D.tech, D.sales]) { // Tech has 1 ACTIVE (Carol), Sales has 2 (Alice, Bob)
    const fake = createFakeDb();
    const r = await call('status', ACTORS.founder, id, { isActive: false }, fake);
    assert.deepEqual([r.status, r.body], [409, { error: DEPARTMENT_MUTATION_ERRORS.hasActiveMembers }]);
    assert.ok(fake.state.departments.every((d) => d.isActive));
    assert.equal(fake.state.audits.length, 0);
  }
});

test('8.1f-4: reactivation changes only isActive (the head and members stay as they were)', async () => {
  const fake = createFakeDb();
  const sales = fake.state.departments[0];
  sales.isActive = false;
  const before = snapshot(fake);
  const r = await call('status', ACTORS.elevated, D.sales, { isActive: true }, fake);
  assert.equal(r.status, 200);
  assert.deepEqual({ ...sales }, { id: D.sales, name: 'Sales', code: 'SALES', description: 'Sales team', isActive: true, headOfDepartmentId: E.alice });
  assert.equal(snapshot(fake), before);
  assert.equal(fake.state.audits[0].action, 'DEPARTMENT_REACTIVATE');
  const noop = await call('status', ACTORS.elevated, D.sales, { isActive: true }, fake);
  assert.equal(noop.status, 200);
  assert.equal(fake.state.audits.length, 1, 'no change, no audit row');
});

test('8.1f-4: a concurrency abort (P2034, 40001 or 40P01) of the status transaction: 409, nothing committed', async () => {
  const fake = createFakeDb();
  fake.hooks.afterBody = 'abort';
  const r = await call('status', ACTORS.founder, D.empty, { isActive: false }, fake);
  assert.deepEqual([r.status, r.body], [409, { error: DEPARTMENT_MUTATION_ERRORS.conflict }]);
  assert.equal(fake.state.departments[2].isActive, true);
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-4: invalid bodies are rejected; an audit failure rolls the status back', async () => {
  const fake = createFakeDb();
  for (const payload of [{}, { isActive: 'false' }, { isActive: 0 }, { isActive: null }, { isActive: false, name: 'x' }, { active: false }]) {
    assert.equal((await call('status', ACTORS.founder, D.empty, payload, fake)).status, 400, JSON.stringify(payload));
  }
  assert.equal(fake.log.transactions, 0);
  fake.hooks.failAudit = true;
  const r = await call('status', ACTORS.founder, D.empty, { isActive: false }, fake);
  assert.deepEqual([r.status, r.body], [503, { error: DEPARTMENT_MUTATION_ERRORS.unavailable }]);
  assert.equal(fake.state.departments[2].isActive, true);
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-2/3/4: every response, success or error, is no-store and never carries database text or a stack', async () => {
  const leaky = new Error('relation "Department" password authentication failed\n    at Object.<anonymous> (/srv/app.js:1:1)');
  for (const op of ['metadata', 'head', 'status'] as Op[]) {
    const [id, payload] = VALID[op];
    const fake = createFakeDb();
    const throwing: DepartmentDb = { $transaction: async () => { throw leaky; } };
    const authorize = authorizeAs(ACTORS.founder);
    const response =
      op === 'metadata' ? await handleUpdateDepartment(req(`/x`, { body: JSON.stringify(payload) }), id, { authorize, update: (c) => updateDepartmentMetadata(throwing, c) })
        : op === 'head' ? await handleSetDepartmentHead(req(`/x`, { body: JSON.stringify(payload) }), id, { authorize, setHead: (c) => setDepartmentHead(throwing, c) })
          : await handleSetDepartmentStatus(req(`/x`, { body: JSON.stringify(payload) }), id, { authorize, setStatus: (c) => setDepartmentStatus(throwing, c) });
    const text = await response.text();
    assert.equal(response.status, 503, op);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(text, JSON.stringify({ error: DEPARTMENT_MUTATION_ERRORS.unavailable }));
    for (const r of [await call(op, ACTORS.founder, id, payload, fake), await call(op, ACTORS.employee, id, payload, fake), await call(op, ACTORS.founder, 'bad', payload, fake)]) {
      assert.equal(r.cache, 'no-store');
    }
  }
});
