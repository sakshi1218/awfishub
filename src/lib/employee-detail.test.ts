// Run: node --import tsx --test src/lib/employee-detail.test.ts
// Milestone 8.1c: GET /api/employees/[id]. Offline: identity and RBAC data are injected into the REAL 7C core
// (authorizePermission); the "database" applies exactly the `where` the handler passes (the id AND the scope), and the
// `where` itself is asserted, so scope enforcement is shown to happen in the one query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DETAIL_ERRORS, DETAIL_SELECT, handleEmployeeDetail, type DetailDeps, type DetailRow } from './employee-detail';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding, type WhereFragment } from './authz-core';

const DEPT_A = randomUUID();
const DEPT_B = randomUUID();
const ids = {
  founder: randomUUID(), director: randomUUID(), manager: randomUUID(), report: randomUUID(), indirect: randomUUID(),
  stranger: randomUUID(), employee: randomUUID(), peer: randomUUID(),
};
type Person = DetailRow & { passwordHash: string; authUserId: string; isDemo: boolean; identityVerifiedAt: Date };
const JOINED = new Date('2025-04-01T00:00:00.000Z');
const person = (id: string, name: string, dept: string | null, mgr: Person | null = null): Person => ({
  id, employeeId: `ML-${name.slice(0, 3).toUpperCase()}`, name, email: `${name.toLowerCase()}@mindlyft.example`, avatarUrl: null,
  designation: 'Staff', role: 'EMPLOYEE', status: 'ACTIVE', joiningDate: JOINED, departmentId: dept,
  department: dept ? { id: dept, name: dept === DEPT_A ? 'Sales' : 'Tech' } : null,
  reportingManager: mgr ? { id: mgr.id, name: mgr.name, designation: mgr.designation, departmentId: mgr.departmentId } : null,
  passwordHash: 'scrypt$secret', authUserId: randomUUID(), isDemo: false, identityVerifiedAt: new Date(),
});
const founder = person(ids.founder, 'Founder', null);
const director = person(ids.director, 'Director', DEPT_B, founder);
const manager = person(ids.manager, 'Manager', DEPT_B, director);
const report = person(ids.report, 'Report', DEPT_B, manager);
const indirect = person(ids.indirect, 'Indirect', DEPT_B, report);
const stranger = person(ids.stranger, 'Stranger', DEPT_B);
const employee = person(ids.employee, 'Employee', DEPT_A, founder);
const peer = person(ids.peer, 'Peer', DEPT_A);
const PEOPLE = [founder, director, manager, report, indirect, stranger, employee, peer];

const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const ACTORS = {
  founder: actor(ids.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [hold('employees.view', 'ORG', 'role', 'FOUNDER'), hold('employees.manage', 'ORG', 'role', 'FOUNDER')] }),
  hr: actor(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.view', 'ORG', 'role', 'HR'), hold('employees.manage', 'ORG', 'role', 'HR')] }),
  viewOnlyOrg: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [hold('employees.view', 'ORG', 'role', 'ADMIN')] }),
  director: actor(ids.director, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')],
    relations: { directReportIds: [ids.manager], reportingTreeIds: [ids.manager, ids.report, ids.indirect] },
  }),
  manager: actor(ids.manager, {
    roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')],
    relations: { directReportIds: [ids.report], reportingTreeIds: [ids.report, ids.indirect] },
  }),
  employee: actor(ids.employee, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }),
  deptManage: actor(ids.employee, {
    roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')],
    departmentGrants: [{ permission: 'employees.view', departmentId: DEPT_A }, { permission: 'employees.manage', departmentId: DEPT_A }],
  }),
  noView: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }] }),
};

function matches(row: Person, where: WhereFragment): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as WhereFragment[]).some((w) => matches(row, w));
    if (key === 'AND') return (cond as WhereFragment[]).every((w) => matches(row, w));
    const value = (row as Record<string, unknown>)[key];
    if (cond !== null && typeof cond === 'object') {
      const c = cond as { in?: unknown[] };
      if (!Array.isArray(c.in)) throw new Error(`unexpected where for ${key}`);
      return c.in.includes(value);
    }
    return value === cond;
  });
}

type Who = RawActorData | 'unauthenticated' | 'unlinked' | 'unavailable';
function setup(who: Who) {
  const queries: WhereFragment[] = [];
  const deps: DetailDeps = {
    authorize: () =>
      authorizePermission(
        {
          resolveIdentity: async () =>
            who === 'unauthenticated' ? { ok: false, status: 401, error: AUTH_ERRORS.unauthenticated }
              : who === 'unlinked' ? { ok: false, status: 403, error: AUTH_ERRORS.noEmployee }
                : who === 'unavailable' ? { ok: false, status: 503, error: AUTH_ERRORS.unavailable }
                  : { ok: true, employee: { id: who.actor.id } },
          loadActorData: async () => who as RawActorData,
        },
        'employees.view',
      ),
    find: async (where) => {
      queries.push(where);
      return PEOPLE.find((p) => matches(p, where)) ?? null;
    },
  };
  return { deps, queries };
}
const get = async (who: Who, id: string) => {
  const { deps, queries } = setup(who);
  const response = await handleEmployeeDetail(id, deps);
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), queries };
};
const NOT_FOUND = { error: DETAIL_ERRORS.notFound };

test('8.1c: unauthenticated 401, unlinked 403, identity outage 503: no query, fixed message, no-store', async () => {
  for (const [who, status] of [['unauthenticated', 401], ['unlinked', 403], ['unavailable', 503]] as const) {
    const r = await get(who, ids.report);
    assert.equal(r.status, status);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.queries.length, 0);
  }
  const thrown = await handleEmployeeDetail(ids.report, { authorize: async () => { throw new Error('boom'); }, find: async () => { throw new Error('must not run'); } });
  assert.equal(thrown.status, 503);
  assert.equal(thrown.headers.get('cache-control'), 'no-store');
});

test('8.1c: an authenticated actor without employees.view is refused (403) before any query', async () => {
  const r = await get(ACTORS.noView, ids.report);
  assert.equal(r.status, 403);
  assert.equal(r.cache, 'no-store');
  assert.equal(r.queries.length, 0);
  // Even for an id that does not exist: authorization comes first, so there is nothing to probe.
  assert.equal((await get(ACTORS.noView, randomUUID())).status, 403);
});

test('8.1c: ORG scope reads anyone; the query is the id AND an unrestricted scope', async () => {
  for (const a of [ACTORS.founder, ACTORS.hr, ACTORS.viewOnlyOrg]) {
    const r = await get(a, ids.indirect);
    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'Indirect');
    assert.deepEqual(r.queries, [{ AND: [{}, { id: ids.indirect }] }]);
  }
});

test('8.1c: REPORTING_TREE reads the tree (and self) but not unrelated employees; DIRECT_REPORTS only direct reports', async () => {
  for (const [id, name] of [[ids.manager, 'Manager'], [ids.report, 'Report'], [ids.indirect, 'Indirect'], [ids.director, 'Director']] as const) {
    assert.equal((await get(ACTORS.director, id)).body.name, name);
  }
  const tree = await get(ACTORS.director, ids.indirect);
  assert.deepEqual(tree.queries, [{ AND: [{ id: { in: [ids.director, ids.manager, ids.report, ids.indirect].sort() } }, { id: ids.indirect }] }]);
  for (const id of [ids.stranger, ids.employee, ids.founder]) assert.deepEqual((await get(ACTORS.director, id)).body, NOT_FOUND);

  assert.equal((await get(ACTORS.manager, ids.report)).body.name, 'Report');
  assert.equal((await get(ACTORS.manager, ids.manager)).body.name, 'Manager');
  assert.deepEqual((await get(ACTORS.manager, ids.indirect)).body, NOT_FOUND, 'DIRECT_REPORTS excludes indirect reports');
  assert.deepEqual((await get(ACTORS.manager, ids.director)).body, NOT_FOUND);
});

test('8.1c: OWN scope reads only the actor\'s own record; a same-department peer is not visible', async () => {
  const own = await get(ACTORS.employee, ids.employee);
  assert.equal(own.status, 200);
  assert.deepEqual(own.queries, [{ AND: [{ id: { in: [ids.employee] } }, { id: ids.employee }] }]);
  for (const id of [ids.peer, ids.founder, ids.manager]) assert.deepEqual((await get(ACTORS.employee, id)).body, NOT_FOUND);
});

test('8.1c: out-of-scope, nonexistent and malformed ids give the identical 404 (no existence leak)', async () => {
  const outOfScope = await get(ACTORS.employee, ids.peer); // exists, outside OWN scope
  const missing = await get(ACTORS.employee, randomUUID()); // does not exist
  const malformed = await get(ACTORS.employee, 'ML-E01');
  const traversal = await get(ACTORS.employee, `${ids.peer}' OR '1'='1`);
  for (const r of [outOfScope, missing, malformed, traversal]) {
    assert.equal(r.status, 404);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(r.body, NOT_FOUND);
  }
  assert.equal(malformed.queries.length, 0, 'a malformed id never reaches the database');
  assert.equal(traversal.queries.length, 0);
  assert.equal(outOfScope.queries.length, 1);
});

test('8.1c: the scope can never be widened by the id: the AND keeps both conditions', async () => {
  const r = await get(ACTORS.employee, ids.peer);
  const [where] = r.queries as { AND: WhereFragment[] }[];
  assert.equal(where.AND.length, 2);
  assert.deepEqual(where.AND[0], { id: { in: [ids.employee] } }, 'the authorization scope is intact');
  assert.deepEqual(where.AND[1], { id: ids.peer });
});

test('8.1c: email only with employees.manage over THAT record', async () => {
  for (const a of [ACTORS.founder, ACTORS.hr]) assert.equal((await get(a, ids.report)).body.email, 'report@mindlyft.example');
  // View-only ORG actor, tree/direct/own actors: no email key at all.
  for (const [a, id] of [[ACTORS.viewOnlyOrg, ids.report], [ACTORS.director, ids.report], [ACTORS.manager, ids.report], [ACTORS.employee, ids.employee]] as const) {
    const r = await get(a, id);
    assert.equal(r.status, 200);
    assert.ok(!('email' in r.body), 'email omitted');
    assert.ok(!JSON.stringify(r.body).includes('@mindlyft.example'));
  }
  // employees.manage held for DEPT_A only: own record and DEPT_A peer yes; nobody else is even visible.
  assert.equal((await get(ACTORS.deptManage, ids.peer)).body.email, 'peer@mindlyft.example');
  assert.equal((await get(ACTORS.deptManage, ids.employee)).body.email, 'employee@mindlyft.example');
});

test('8.1c: the manager is returned only when independently accessible under employees.view; otherwise null', async () => {
  // Founder (ORG): Report\'s manager is visible.
  assert.deepEqual((await get(ACTORS.founder, ids.report)).body.reportingManager, { id: ids.manager, name: 'Manager', designation: 'Staff' });
  // Director (tree): Report\'s manager (Manager) is in the tree; Director\'s own manager (Founder) is not.
  assert.deepEqual((await get(ACTORS.director, ids.report)).body.reportingManager, { id: ids.manager, name: 'Manager', designation: 'Staff' });
  assert.equal((await get(ACTORS.director, ids.director)).body.reportingManager, null);
  // Manager (direct reports): Report\'s manager is the actor themself (visible); Manager\'s own manager is not.
  assert.deepEqual((await get(ACTORS.manager, ids.report)).body.reportingManager, { id: ids.manager, name: 'Manager', designation: 'Staff' });
  assert.equal((await get(ACTORS.manager, ids.manager)).body.reportingManager, null);
  // OWN: the Employee\'s manager (Founder) is outside scope: null, and the name is not disclosed anywhere.
  const own = await get(ACTORS.employee, ids.employee);
  assert.equal(own.body.reportingManager, null);
  assert.ok(!JSON.stringify(own.body).includes('Founder'));
  // A person with no manager: null.
  assert.equal((await get(ACTORS.founder, ids.stranger)).body.reportingManager, null);
});

test('8.1c: only allow-listed core fields; no secrets, identity links, balances or nested resources', async () => {
  const r = await get(ACTORS.founder, ids.report);
  assert.deepEqual(Object.keys(r.body).sort(),
    ['avatarUrl', 'department', 'designation', 'email', 'employeeId', 'id', 'joiningDate', 'name', 'reportingManager', 'role', 'status']);
  assert.equal(r.body.joiningDate, JOINED.toISOString());
  assert.deepEqual(Object.keys(r.body.department).sort(), ['id', 'name']);
  assert.deepEqual(Object.keys(r.body.reportingManager).sort(), ['designation', 'id', 'name']);
  const text = JSON.stringify(r.body);
  for (const secret of ['scrypt$', 'passwordHash', 'authUserId', 'isDemo', 'identityVerified', 'departmentId', 'leaveBalance']) assert.ok(!text.includes(secret), secret);
  assert.ok(!text.includes(report.authUserId));
  // Nested resources governed by other permissions are neither selected nor returned.
  for (const nested of ['tasksAssigned', 'tasksReceived', 'dailyReports', 'meetingsHosted', 'reportingHistory', 'subordinates', 'directorSubordinates', 'reportingDirector', 'attendances', 'leaveRequests', 'auditLogs', 'accountLinkTokens']) {
    assert.ok(!(nested in r.body), nested);
    assert.ok(!Object.keys(DETAIL_SELECT).includes(nested), `${nested} is not selected`);
  }
  for (const forbidden of ['passwordHash', 'authUserId', 'isDemo', 'identityVerifiedAt', 'identityVerifiedById', 'leaveBalanceCasual', 'leaveBalanceSick', 'leaveBalancePrivilege']) {
    assert.ok(!Object.keys(DETAIL_SELECT).includes(forbidden), `${forbidden} is not selected`);
  }
});

test('8.1c: a database failure is a fixed 503; every response carries no-store', async () => {
  const { deps } = setup(ACTORS.founder);
  const failed = await handleEmployeeDetail(ids.report, { ...deps, find: async () => { throw new Error('connection to db.internal:5432 failed for user awfishub_dev'); } });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: DETAIL_ERRORS.unavailable });
  const responses = [
    await handleEmployeeDetail(ids.report, deps),
    await handleEmployeeDetail('bad', deps),
    await handleEmployeeDetail(randomUUID(), deps),
    failed,
    await handleEmployeeDetail(ids.report, setup('unauthenticated').deps),
    await handleEmployeeDetail(ids.report, setup(ACTORS.noView).deps),
  ];
  for (const response of responses) assert.equal(response.headers.get('cache-control'), 'no-store');
});
