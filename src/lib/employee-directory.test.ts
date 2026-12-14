// Run: node --import tsx --test src/lib/employee-directory.test.ts
// Milestone 8.1b: GET /api/employees. Offline: identity and RBAC data are injected into the REAL 7C core
// (authorizePermission); the "database" is an in-memory list that applies exactly the `where` the handler passes, and
// the `where` itself is asserted, so the filtering is shown to happen in the query, not in application code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DIRECTORY_ERRORS,
  DIRECTORY_SELECT,
  handleListEmployees,
  type DirectoryDeps,
  type DirectoryRow,
} from './employee-directory';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding, type WhereFragment } from './authz-core';

// ---------- people (an org with two departments) ----------

const DEPT_A = randomUUID();
const DEPT_B = randomUUID();
const ids = {
  founder: randomUUID(), director: randomUUID(), manager: randomUUID(), report: randomUUID(), indirect: randomUUID(),
  stranger: randomUUID(), employee: randomUUID(), deptPeer: randomUUID(),
};
type Person = DirectoryRow & { passwordHash: string | null; authUserId: string | null; isDemo: boolean; identityVerifiedAt: Date | null };
const person = (id: string, name: string, dept: string | null, managerId: string | null = null, managerDept: string | null = dept): Person => ({
  id, employeeId: `ML-${name.slice(0, 3).toUpperCase()}`, name, email: `${name.toLowerCase()}@mindlyft.example`, avatarUrl: null,
  designation: 'Staff', role: 'EMPLOYEE', status: 'ACTIVE', departmentId: dept,
  joiningDate: new Date('2026-01-15T00:00:00.000Z'),
  department: dept ? { id: dept, name: dept === DEPT_A ? 'Sales' : 'Tech' } : null,
  reportingManager: managerId ? { id: managerId, name: 'Mgr', designation: 'Manager', departmentId: managerDept } : null,
  // Sensitive columns that must never reach the response even if a query returned them.
  passwordHash: 'scrypt$secret', authUserId: randomUUID(), isDemo: false, identityVerifiedAt: new Date(),
});
const PEOPLE: Person[] = [
  person(ids.founder, 'Founder', null),
  person(ids.director, 'Director', DEPT_B),
  person(ids.manager, 'Manager', DEPT_B, ids.director),
  person(ids.report, 'Report', DEPT_B, ids.manager),
  person(ids.indirect, 'Indirect', DEPT_B, ids.report),
  person(ids.stranger, 'Stranger', DEPT_B),
  person(ids.employee, 'Employee', DEPT_A, ids.founder, null), // reports to the Founder (outside DEPT_A, no department)
  person(ids.deptPeer, 'Peer', DEPT_A),
];

// ---------- RBAC data for each actor (as authz-data.ts would load it) ----------

const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({
  source, sourceCode, permission, scope, isSensitive: false,
});
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] },
  ...over,
});
const ACTORS = {
  founder: actor(ids.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [hold('employees.view', 'ORG', 'role', 'FOUNDER'), hold('employees.manage', 'ORG', 'role', 'FOUNDER')] }),
  elevated: actor(ids.director, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }],
    holdings: [hold('employees.view', 'ORG', 'bundle', 'ELEVATED_DIRECTOR'), hold('employees.manage', 'ORG', 'bundle', 'ELEVATED_DIRECTOR')],
  }),
  hr: actor(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.view', 'ORG', 'role', 'HR'), hold('employees.manage', 'ORG', 'role', 'HR')] }),
  director: actor(ids.director, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')],
    relations: { directReportIds: [ids.manager], reportingTreeIds: [ids.manager, ids.report, ids.indirect] },
  }),
  manager: actor(ids.manager, {
    roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')],
    relations: { directReportIds: [ids.report], reportingTreeIds: [ids.report, ids.indirect] },
  }),
  employee: actor(ids.employee, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }),
  deptGrant: actor(ids.employee, {
    roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')],
    departmentGrants: [{ permission: 'employees.view', departmentId: DEPT_B }],
  }),
  deptManage: actor(ids.employee, {
    roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')],
    departmentGrants: [{ permission: 'employees.view', departmentId: DEPT_A }, { permission: 'employees.manage', departmentId: DEPT_A }],
  }),
  noView: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }] }),
};

// ---------- the in-memory database: applies exactly the given where ----------

function matches(row: Person, where: WhereFragment): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as WhereFragment[]).some((w) => matches(row, w));
    if (key === 'AND') return (cond as WhereFragment[]).every((w) => matches(row, w));
    const c = cond as { in?: unknown[] };
    if (!c || !Array.isArray(c.in)) throw new Error(`unexpected where for ${key}: ${JSON.stringify(cond)}`);
    return c.in.includes((row as Record<string, unknown>)[key]);
  });
}

function setup(data: RawActorData | 'unauthenticated' | 'unlinked' | 'unavailable') {
  const queries: WhereFragment[] = [];
  const deps: DirectoryDeps = {
    authorize: () =>
      authorizePermission(
        {
          resolveIdentity: async () =>
            data === 'unauthenticated' ? { ok: false, status: 401, error: AUTH_ERRORS.unauthenticated }
              : data === 'unlinked' ? { ok: false, status: 403, error: AUTH_ERRORS.noEmployee }
                : data === 'unavailable' ? { ok: false, status: 503, error: AUTH_ERRORS.unavailable }
                  : { ok: true, employee: { id: data.actor.id } },
          loadActorData: async () => data as RawActorData,
        },
        'employees.view',
      ),
    list: async (where) => {
      queries.push(where);
      return PEOPLE.filter((p) => matches(p, where));
    },
  };
  return { deps, queries };
}

const run = async (data: Parameters<typeof setup>[0]) => {
  const { deps, queries } = setup(data);
  const response = await handleListEmployees(deps);
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), queries };
};
const names = (body: { name: string }[]) => body.map((e) => e.name).sort();

// ---------- tests ----------

test('8.1b: unauthenticated 401, unlinked 403, identity outage 503 — no query, fixed message, no-store', async () => {
  for (const [data, status] of [['unauthenticated', 401], ['unlinked', 403], ['unavailable', 503]] as const) {
    const r = await run(data);
    assert.equal(r.status, status);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.queries.length, 0, 'no database query before authorization');
  }
  const thrown = await handleListEmployees({ authorize: async () => { throw new Error('boom'); }, list: async () => { throw new Error('must not run'); } });
  assert.equal(thrown.status, 503);
  assert.equal(thrown.headers.get('cache-control'), 'no-store');
});

test('8.1b: an authenticated actor without employees.view is refused (403), with no query', async () => {
  const r = await run(ACTORS.noView);
  assert.equal(r.status, 403);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(Object.keys(r.body), ['error']);
  assert.equal(r.queries.length, 0);
});

test('8.1b: Founder, ELEVATED_DIRECTOR and HR (ORG) see the whole organization through an unrestricted query', async () => {
  for (const a of [ACTORS.founder, ACTORS.elevated, ACTORS.hr]) {
    const r = await run(a);
    assert.equal(r.status, 200);
    assert.deepEqual(r.queries, [{}], 'ORG is the only scope that yields an unrestricted filter');
    assert.equal(r.body.length, PEOPLE.length);
  }
});

test('8.1b: Director sees the reporting tree only (plus self), filtered in the query', async () => {
  const r = await run(ACTORS.director);
  assert.equal(r.status, 200);
  assert.deepEqual(names(r.body), ['Director', 'Indirect', 'Manager', 'Report']);
  assert.deepEqual(r.queries, [{ id: { in: [ids.director, ids.manager, ids.report, ids.indirect].sort() } }]);
});

test('8.1b: Manager sees direct reports only (plus self), not indirect reports or the organization', async () => {
  const r = await run(ACTORS.manager);
  assert.deepEqual(names(r.body), ['Manager', 'Report']);
  assert.deepEqual(r.queries, [{ id: { in: [ids.manager, ids.report].sort() } }]);
});

test('8.1b: OWN scope returns only the actor\'s own record', async () => {
  const r = await run(ACTORS.employee);
  assert.deepEqual(names(r.body), ['Employee']);
  assert.deepEqual(r.queries, [{ id: { in: [ids.employee] } }]);
});

test('8.1b: department membership alone does not broaden visibility; only an explicit department grant does', async () => {
  // The employee and "Peer" share DEPT_A, but OWN scope shows only the employee.
  const own = await run(ACTORS.employee);
  assert.ok(!names(own.body).includes('Peer'));
  // A department grant for DEPT_B reaches exactly DEPT_B (plus self), never DEPT_A peers or anything else.
  const granted = await run(ACTORS.deptGrant);
  assert.deepEqual(names(granted.body), ['Director', 'Employee', 'Indirect', 'Manager', 'Report', 'Stranger']);
  assert.deepEqual(granted.queries, [{ OR: [{ id: { in: [ids.employee] } }, { departmentId: { in: [DEPT_B] } }] }]);
  assert.ok(!names(granted.body).includes('Peer') && !names(granted.body).includes('Founder'));
});

test('8.1b: email only where the actor holds employees.manage for that record', async () => {
  for (const a of [ACTORS.founder, ACTORS.elevated, ACTORS.hr]) {
    const r = await run(a);
    assert.ok(r.body.every((e: { email?: string }) => typeof e.email === 'string' && e.email.endsWith('@mindlyft.example')));
  }
  for (const a of [ACTORS.director, ACTORS.manager, ACTORS.employee, ACTORS.deptGrant]) {
    const r = await run(a);
    assert.ok(r.body.length > 0);
    assert.ok(r.body.every((e: Record<string, unknown>) => !('email' in e)), 'no email without employees.manage');
    assert.ok(r.body.every((e: Record<string, unknown>) => !('joiningDate' in e)), 'no joining date without employees.manage');
    assert.ok(!JSON.stringify(r.body).includes('@mindlyft.example'));
  }
  // employees.manage granted for DEPT_A only: emails for DEPT_A rows, none elsewhere.
  const r = await run(ACTORS.deptManage);
  const byName = Object.fromEntries(r.body.map((e: { name: string; email?: string }) => [e.name, e.email]));
  assert.deepEqual(Object.keys(byName).sort(), ['Employee', 'Peer']);
  assert.equal(byName.Employee, 'employee@mindlyft.example');
  assert.equal(byName.Peer, 'peer@mindlyft.example');
});

test('8.1b: only allow-listed fields: no secrets, identity links, flags or nested records', async () => {
  const r = await run(ACTORS.founder);
  const allowed = ['avatarUrl', 'department', 'designation', 'employeeId', 'id', 'name', 'reportingManager', 'role', 'status'];
  for (const e of r.body as Record<string, unknown>[]) {
    assert.deepEqual(Object.keys(e).sort(), [...allowed, ...(e.email ? ['email', 'joiningDate'] : [])].sort());
    if (e.email) assert.equal(e.joiningDate, '2026-01-15T00:00:00.000Z');
    assert.deepEqual(Object.keys(e.department as object ?? {}).sort(), (e.department ? ['id', 'name'] : []));
    if (e.reportingManager) assert.deepEqual(Object.keys(e.reportingManager as object).sort(), ['designation', 'id', 'name']);
  }
  const text = JSON.stringify(r.body);
  for (const p of PEOPLE) assert.ok(!text.includes(p.authUserId!), 'no Auth user id');
  assert.ok(!text.includes('scrypt$') && !text.includes('passwordHash') && !text.includes('isDemo') && !text.includes('identityVerified'));
  assert.ok(!text.includes('departmentId'), 'the internal department id column is not returned');
  // The database select itself never reads sensitive columns or nested records governed by other permissions.
  const selected = Object.keys(DIRECTORY_SELECT).sort();
  for (const forbidden of ['passwordHash', 'authUserId', 'isDemo', 'identityVerifiedAt', 'identityVerifiedById', 'tasksAssigned', 'tasksReceived', 'dailyReports', 'meetingsHosted', 'accountLinkTokens', 'auditLogs', 'leaveBalanceCasual']) {
    assert.ok(!selected.includes(forbidden), forbidden);
  }
});

// ---------- 8.1c Phase A: the manager is shown only when independently accessible ----------

const managerOf = (body: { name: string; reportingManager: { id: string; name: string; designation: string } | null }[], name: string) =>
  body.find((e) => e.name === name)?.reportingManager;

test('8.1c-A: OWN-scoped employee whose manager is outside their scope gets reportingManager null', async () => {
  const r = await run(ACTORS.employee);
  assert.deepEqual(names(r.body), ['Employee']);
  assert.equal(managerOf(r.body, 'Employee'), null);
  assert.ok(!JSON.stringify(r.body).includes('Founder'), 'the manager name is not disclosed');
  assert.deepEqual(r.queries, [{ id: { in: [ids.employee] } }], 'the list query is not broadened to make the manager visible');
});

test('8.1c-A: a manager who is independently accessible is returned (Manager scope: own record excluded, report visible)', async () => {
  // The Manager sees Report; Report's manager is the Manager themself, who is in the Manager's own scope.
  const r = await run(ACTORS.manager);
  assert.deepEqual(managerOf(r.body, 'Report'), { id: ids.manager, name: 'Mgr', designation: 'Manager' });
  // The Manager's own manager (the Director) is outside DIRECT_REPORTS scope: null.
  assert.equal(managerOf(r.body, 'Manager'), null);
});

test('8.1c-A: REPORTING_TREE and ORG actors receive a manager only when that manager is independently accessible', async () => {
  const tree = await run(ACTORS.director);
  assert.deepEqual(names(tree.body), ['Director', 'Indirect', 'Manager', 'Report']);
  assert.deepEqual(managerOf(tree.body, 'Report'), { id: ids.manager, name: 'Mgr', designation: 'Manager' }, 'in the tree');
  assert.deepEqual(managerOf(tree.body, 'Indirect'), { id: ids.report, name: 'Mgr', designation: 'Manager' }, 'in the tree');
  // A Director's tree excludes the Founder: a report whose manager is the Founder would get null (Employee is not in the tree,
  // so check the rule directly through an ORG-less actor whose scope includes a person managed by an out-of-scope manager).
  const org = await run(ACTORS.founder);
  assert.deepEqual(managerOf(org.body, 'Employee'), { id: ids.founder, name: 'Mgr', designation: 'Manager' }, 'ORG: everyone is accessible');
  assert.equal(managerOf(org.body, 'Founder'), null, 'no manager');
});

test('8.1c-A: department grants make a manager visible only inside the granted department', async () => {
  const granted = await run(ACTORS.deptGrant); // OWN + department grant for DEPT_B
  assert.deepEqual(managerOf(granted.body, 'Report'), { id: ids.manager, name: 'Mgr', designation: 'Manager' }, 'manager is in DEPT_B');
  assert.equal(managerOf(granted.body, 'Employee'), null, 'the Founder (no department) is outside the grant');
});

test('8.1c-A: email visibility and list filtering are unchanged by the manager rule', async () => {
  const r = await run(ACTORS.deptManage);
  assert.deepEqual(names(r.body), ['Employee', 'Peer']);
  assert.ok(r.body.every((e: { email?: string }) => typeof e.email === 'string'));
  assert.deepEqual(r.queries, [{ OR: [{ id: { in: [ids.employee] } }, { departmentId: { in: [DEPT_A] } }] }]);
});

test('8.1b: a database failure is a fixed 503 with no-store and no details', async () => {
  const { deps } = setup(ACTORS.founder);
  const response = await handleListEmployees({ ...deps, list: async () => { throw new Error('connection to db.internal:5432 failed for user awfishub_dev'); } });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: DIRECTORY_ERRORS.unavailable });
});
