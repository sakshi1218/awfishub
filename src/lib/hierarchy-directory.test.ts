// Run: node --import tsx --test src/lib/hierarchy-directory.test.ts
// Milestone 8.1e: GET /api/hierarchy. Offline: identity and RBAC data feed the REAL 7C core (authorizePermission); the
// in-memory "database" applies exactly the `where` the handler passes, and that `where` is asserted. No database is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  buildForest,
  handleHierarchy,
  hierarchyScopeKind,
  HIERARCHY_ERRORS,
  HIERARCHY_SELECT,
  MAX_HIERARCHY_DEPTH,
  type HierarchyDeps,
  type HierarchyNode,
  type HierarchyRow,
} from './hierarchy-directory';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, loadActorContext, type RawActorData, type RawHolding, type WhereFragment } from './authz-core';

const DEPT = randomUUID();
const ids = {
  founder: randomUUID(), director: randomUUID(), manager: randomUUID(), report: randomUUID(), indirect: randomUUID(),
  assignee: randomUUID(), stranger: randomUUID(), otherMgr: randomUUID(), otherReport: randomUUID(), ops: randomUUID(),
};
type Person = HierarchyRow & { passwordHash: string; authUserId: string; role: string };
const person = (id: string, name: string, manager: string | null = null, director: string | null = null, status = 'ACTIVE'): Person => ({
  id, employeeId: `ML-${name.slice(0, 4).toUpperCase()}`, name, email: `${name.toLowerCase()}@mindlyft.example`, designation: 'Staff', status,
  departmentId: DEPT, department: { id: DEPT, name: 'Tech' }, reportingManagerId: manager, reportingDirectorId: director,
  passwordHash: 'scrypt$secret', authUserId: randomUUID(), role: 'FOUNDER', // legacy role text: must never matter
});
const PEOPLE: Person[] = [
  person(ids.founder, 'Founder'),
  person(ids.director, 'Director', null, ids.founder),
  person(ids.manager, 'Manager', ids.director),
  person(ids.report, 'Report', ids.manager),
  person(ids.indirect, 'Indirect', ids.report, null, 'INACTIVE'),
  person(ids.assignee, 'Assignee', null, ids.director),
  person(ids.stranger, 'Stranger'),
  person(ids.otherMgr, 'OtherMgr', ids.founder),
  person(ids.otherReport, 'OtherRep', ids.otherMgr),
  person(ids.ops, 'OpsHead'),
];

const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const view = (scope: string, code = 'X') => hold('hierarchy.view', scope, 'role', code);
const ACTORS = {
  founder: actor(ids.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [view('ORG', 'FOUNDER'), hold('employees.manage', 'ORG', 'role', 'FOUNDER')] }),
  adminOrg: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [view('ORG', 'ADMIN')] }), // ORG view, no employees.manage here
  director: actor(ids.director, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [view('REPORTING_TREE', 'DIRECTOR')],
    relations: { directReportIds: [ids.manager], reportingTreeIds: [ids.manager, ids.report, ids.indirect, ids.assignee] },
  }),
  managerDirect: actor(ids.manager, { // a Manager only if an explicit hierarchy.view DIRECT_REPORTS grant exists
    roles: [{ code: 'MANAGER', isProtected: false }], holdings: [view('DIRECT_REPORTS', 'MANAGER')],
    relations: { directReportIds: [ids.report], reportingTreeIds: [ids.report, ids.indirect] },
  }),
  managerCatalogue: actor(ids.manager, { // the shipped MANAGER role holds NO hierarchy.view
    roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')],
    relations: { directReportIds: [ids.report], reportingTreeIds: [ids.report, ids.indirect] },
  }),
  employee: actor(ids.report, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }),
  opsHead: actor(ids.ops, { roles: [{ code: 'OPERATIONS_HEAD', isProtected: false }], holdings: [hold('leave.view', 'ORG', 'role', 'OPERATIONS_HEAD'), hold('attendance.view', 'ORG', 'role', 'OPERATIONS_HEAD')] }),
  own: actor(ids.report, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [view('OWN', 'EMPLOYEE')] }),
  departmentScope: actor(ids.report, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [view('DEPARTMENT', 'EMPLOYEE')] }),
  departmentGrant: actor(ids.report, { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'hierarchy.view', departmentId: DEPT }] }),
  noView: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }] }),
};

function matches(row: Person, where: WhereFragment): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as WhereFragment[]).some((w) => matches(row, w));
    if (key === 'AND') return (cond as WhereFragment[]).every((w) => matches(row, w));
    const c = cond as { in?: unknown[] };
    if (!c || !Array.isArray(c.in)) throw new Error(`unexpected where for ${key}`);
    return c.in.includes((row as Record<string, unknown>)[key]);
  });
}

type Who = RawActorData | 'unauthenticated' | 'unlinked' | 'unavailable';
function setup(who: Who, people: Person[] = PEOPLE) {
  const queries: WhereFragment[] = [];
  const deps: HierarchyDeps = {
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
        'hierarchy.view',
      ),
    list: async (where) => {
      queries.push(where);
      return people.filter((p) => matches(p, where));
    },
  };
  return { deps, queries };
}
const get = async (who: Who, people?: Person[]) => {
  const { deps, queries } = setup(who, people);
  const response = await handleHierarchy(deps);
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), queries };
};
const flatten = (nodes: HierarchyNode[]): HierarchyNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);
const names = (nodes: HierarchyNode[]) => flatten(nodes).map((n) => n.name).sort();

test('8.1e: unauthenticated 401, unlinked 403, identity outage 503: no query, fixed message, no-store', async () => {
  for (const [who, status] of [['unauthenticated', 401], ['unlinked', 403], ['unavailable', 503]] as const) {
    const r = await get(who);
    assert.equal(r.status, status);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.queries.length, 0);
  }
  const thrown = await handleHierarchy({ authorize: async () => { throw new Error('boom'); }, list: async () => { throw new Error('must not run'); } });
  assert.equal(thrown.status, 503);
  assert.equal(thrown.headers.get('cache-control'), 'no-store');
});

test('8.1e: no hierarchy.view means 403 with no query: shipped Manager, Employee, Operations Head and Finance roles', async () => {
  for (const a of [ACTORS.noView, ACTORS.managerCatalogue, ACTORS.employee, ACTORS.opsHead]) {
    const r = await get(a);
    assert.equal(r.status, 403);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.queries.length, 0, 'no database query without the permission');
  }
});

test('8.1e: OWN, DEPARTMENT and department-grant-only actors fail closed (403), never reinterpreted as ORG', async () => {
  for (const a of [ACTORS.own, ACTORS.departmentScope, ACTORS.departmentGrant]) {
    const r = await get(a);
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: HIERARCHY_ERRORS.forbidden });
    assert.equal(r.queries.length, 0);
  }
  assert.equal(hierarchyScopeKind(loadCtx(ACTORS.own)), null);
});

const loadCtx = (d: RawActorData) => {
  const r = loadActorContext(d.actor.id, d);
  assert.ok(r.ok);
  return r.ctx;
};

test('8.1e: ORG (Founder, Admin) sees the whole organization through an unrestricted query', async () => {
  for (const a of [ACTORS.founder, ACTORS.adminOrg]) {
    const r = await get(a);
    assert.equal(r.status, 200);
    assert.deepEqual(r.queries, [{}]);
    assert.equal(flatten(r.body.roots).length, PEOPLE.length);
  }
  assert.equal(hierarchyScopeKind(loadCtx(ACTORS.founder)), 'org');
});

test('8.1e: ORG tree is built from reporting relationships, not from the legacy role (every row says role FOUNDER)', async () => {
  const r = await get(ACTORS.founder);
  const byName = (n: string) => flatten(r.body.roots).find((x) => x.name === n)!;
  assert.deepEqual(byName('Founder').children.map((c: HierarchyNode) => c.name), ['Director', 'OtherMgr']);
  assert.deepEqual(byName('Director').children.map((c: HierarchyNode) => c.name), ['Assignee', 'Manager'], 'reportingDirectorId assignee included');
  assert.deepEqual(byName('Manager').children.map((c: HierarchyNode) => c.name), ['Report']);
  const roots = r.body.roots.map((n: HierarchyNode) => n.name);
  assert.deepEqual(roots, ['Founder', 'OpsHead', 'Stranger'], 'people with no visible parent are roots');
});

test('8.1e: REPORTING_TREE shows the actor and the tree only; the query is an explicit id list', async () => {
  const r = await get(ACTORS.director);
  assert.equal(r.status, 200);
  assert.deepEqual(r.queries, [{ id: { in: [ids.director, ids.manager, ids.report, ids.indirect, ids.assignee].sort() } }]);
  assert.deepEqual(names(r.body.roots), ['Assignee', 'Director', 'Indirect', 'Manager', 'Report']);
  assert.deepEqual(r.body.roots.map((n: HierarchyNode) => n.name), ['Director'], 'rooted at the actor: the Founder is not a node or a parent');
  assert.equal(hierarchyScopeKind(loadCtx(ACTORS.director)), 'tree');
});

test('8.1e: DIRECT_REPORTS shows the actor and direct reports only (not indirect reports)', async () => {
  const r = await get(ACTORS.managerDirect);
  assert.deepEqual(r.queries, [{ id: { in: [ids.manager, ids.report].sort() } }]);
  assert.deepEqual(names(r.body.roots), ['Manager', 'Report']);
  assert.ok(!names(r.body.roots).includes('Indirect'));
  assert.equal(hierarchyScopeKind(loadCtx(ACTORS.managerDirect)), 'direct');
});

test('8.1e: no hidden nodes, ids or counts: parents outside the scope never appear anywhere in the response', async () => {
  for (const [a, hidden] of [[ACTORS.director, [ids.founder, ids.otherMgr, ids.otherReport, ids.stranger, ids.ops]], [ACTORS.managerDirect, [ids.director, ids.founder, ids.indirect, ids.assignee]]] as const) {
    const r = await get(a);
    const text = JSON.stringify(r.body);
    for (const id of hidden) assert.ok(!text.includes(id), 'hidden employee id leaked');
    for (const n of ['Founder', 'OtherMgr', 'OtherRep', 'Stranger', 'OpsHead']) if (hidden.some((h) => PEOPLE.find((p) => p.id === h)?.name === n)) assert.ok(!text.includes(n), `${n} leaked`);
    // Every id mentioned anywhere is a node id: no dangling parent/child references, and no counters.
    const nodeIds = new Set(flatten(r.body.roots).map((n) => n.id));
    for (const m of Array.from(text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g))) {
      if (m[0] !== DEPT) assert.ok(nodeIds.has(m[0]), 'every uuid in the response is a visible node');
    }
    assert.ok(!/count|total|reportingManagerId|reportingDirectorId|managerId|parentId/i.test(text));
  }
});

test('8.1e: Operations Head and plain Employees gain no organization-wide access; membership grants nothing', async () => {
  assert.equal((await get(ACTORS.opsHead)).status, 403);
  assert.equal((await get(ACTORS.employee)).status, 403);
  assert.equal((await get(ACTORS.departmentGrant)).status, 403);
  // Everyone shares DEPT in the fixture, yet the tree actor still sees only the tree.
  assert.ok(!names((await get(ACTORS.director)).body.roots).includes('Stranger'));
});

test('8.1e: email only with record-level employees.manage; other fields are the allowlist', async () => {
  const founder = await get(ACTORS.founder);
  assert.ok(flatten(founder.body.roots).every((n) => n.email === `${n.name.toLowerCase()}@mindlyft.example`));
  for (const a of [ACTORS.adminOrg, ACTORS.director, ACTORS.managerDirect]) {
    const r = await get(a);
    assert.ok(flatten(r.body.roots).length > 0);
    assert.ok(flatten(r.body.roots).every((n) => !('email' in n)));
    assert.ok(!JSON.stringify(r.body).includes('@mindlyft.example'));
  }
  for (const n of flatten(founder.body.roots)) {
    assert.deepEqual(Object.keys(n).sort(), ['children', 'department', 'designation', 'email', 'employeeId', 'id', 'name', 'status']);
  }
  const text = JSON.stringify(founder.body);
  for (const secret of ['scrypt$', 'passwordHash', 'authUserId', 'role', 'reportingManagerId', 'reportingDirectorId', 'departmentId']) assert.ok(!text.includes(secret), secret);
  for (const forbidden of ['passwordHash', 'authUserId', 'role', 'tasksAssigned', 'dailyReports', 'leaveBalanceCasual', 'accessGrants', 'reportingHistory', 'isDemo']) {
    assert.ok(!(forbidden in HIERARCHY_SELECT), `${forbidden} is not selected`);
  }
});

test('8.1e: inactive employees stay visible with their status (as in the directory), inside the same scope', async () => {
  const r = await get(ACTORS.director);
  assert.equal(flatten(r.body.roots).find((n) => n.name === 'Indirect')!.status, 'INACTIVE');
});

test('8.1e: cyclic reporting data terminates, loses no node, and the cycle is cut at its smallest id', async () => {
  const a = randomUUID(), b = randomUUID(), c = randomUUID();
  const cyc = [person(a, 'CycA', b), person(b, 'CycB', c), person(c, 'CycC', a), person(randomUUID(), 'Self')];
  const people = [cyc[0], cyc[1], cyc[2], { ...cyc[3], reportingManagerId: cyc[3].id }];
  const r = await get(ACTORS.founder, people);
  assert.equal(r.status, 200);
  assert.equal(flatten(r.body.roots).length, 4, 'every node appears exactly once');
  const smallest = [a, b, c].sort()[0];
  assert.ok(r.body.roots.some((n: HierarchyNode) => n.id === smallest), 'the cycle is cut at its smallest id');
  const forest = buildForest(people, (row) => ({ id: row.id, employeeId: row.employeeId, name: row.name, designation: '', status: '', department: null, children: [] }));
  assert.equal(flatten(forest).length, 4);
});

test('8.1e: depth is bounded: a chain longer than the limit is truncated, never reattached or looped', async () => {
  const chain: Person[] = [];
  for (let i = 0; i < MAX_HIERARCHY_DEPTH + 8; i++) chain.push(person(randomUUID(), `N${String(i).padStart(2, '0')}`, i === 0 ? null : chain[i - 1].id));
  const r = await get(ACTORS.founder, chain);
  const depth = (n: HierarchyNode): number => 1 + Math.max(0, ...n.children.map(depth));
  assert.equal(r.body.roots.length, 1);
  assert.equal(depth(r.body.roots[0]), MAX_HIERARCHY_DEPTH);
  assert.equal(flatten(r.body.roots).length, MAX_HIERARCHY_DEPTH);
});

test('8.1e: a manager outside the scope is never a parent: the node becomes a root instead (no hidden endpoint)', async () => {
  // Tree actor Director: Manager\'s parent is the Director (visible). Direct actor Manager: Manager has no visible parent.
  const direct = await get(ACTORS.managerDirect);
  assert.deepEqual(direct.body.roots.map((n: HierarchyNode) => n.name), ['Manager']);
  assert.deepEqual(direct.body.roots[0].children.map((n: HierarchyNode) => n.name), ['Report']);
});

test('8.1e: a database failure is a fixed 503; every response is no-store', async () => {
  const { deps } = setup(ACTORS.founder);
  const failed = await handleHierarchy({ ...deps, list: async () => { throw new Error('connection to db.internal:5432 failed for user awfishub_dev'); } });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: HIERARCHY_ERRORS.unavailable });
  for (const response of [failed, await handleHierarchy(deps), await handleHierarchy(setup('unauthenticated').deps), await handleHierarchy(setup(ACTORS.noView).deps), await handleHierarchy(setup(ACTORS.own).deps)]) {
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});
