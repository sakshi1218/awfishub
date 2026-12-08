// Run: node --import tsx --test src/lib/department-directory.test.ts
// Milestone 8.1d: GET /api/departments. Offline: identity and RBAC data feed the REAL 7C core (authorizePermission);
// the in-memory "database" applies exactly the department `where` and the member `where` the handler passes, and
// both filters are asserted, so scope enforcement is shown to live in the query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DEPARTMENT_ERRORS,
  departmentSelect,
  handleListDepartments,
  MEMBER_SELECT,
  type DepartmentDeps,
  type DepartmentRow,
} from './department-directory';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding, type WhereFragment } from './authz-core';

const D = { sales: randomUUID(), tech: randomUUID(), ops: randomUUID() };
const ids = { founder: randomUUID(), head: randomUUID(), alice: randomUUID(), bob: randomUUID(), carol: randomUUID(), dave: randomUUID(), opsHead: randomUUID() };

type Emp = { id: string; name: string; designation: string; role: string; status: string; email: string; departmentId: string | null; passwordHash: string; authUserId: string };
const emp = (id: string, name: string, dept: string | null): Emp => ({
  id, name, designation: 'Staff', role: 'EMPLOYEE', status: 'ACTIVE', email: `${name.toLowerCase()}@mindlyft.example`, departmentId: dept,
  passwordHash: 'scrypt$secret', authUserId: randomUUID(),
});
const EMPLOYEES = [emp(ids.founder, 'Founder', null), emp(ids.head, 'Head', D.tech), emp(ids.alice, 'Alice', D.sales), emp(ids.bob, 'Bob', D.sales),
  emp(ids.carol, 'Carol', D.tech), emp(ids.dave, 'Dave', D.tech), emp(ids.opsHead, 'OpsLead', D.ops)];
const DEPARTMENTS = [
  { id: D.sales, name: 'Sales', code: 'SALES', description: 'Sales team', isActive: true, headOfDepartmentId: ids.alice, internalNotes: 'private' },
  { id: D.tech, name: 'Tech', code: 'TECH', description: null, isActive: true, headOfDepartmentId: ids.head, internalNotes: 'private' },
  { id: D.ops, name: 'Ops', code: 'OPS', description: null, isActive: false, headOfDepartmentId: ids.opsHead, internalNotes: 'private' },
];

const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const ACTORS = {
  founder: actor(ids.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: ['departments.view', 'employees.view', 'employees.manage'].map((p) => hold(p, 'ORG', 'role', 'FOUNDER')) }),
  // ORG departments.view but only OWN employees.view: sees every department, but only himself as a member.
  orgDeptOwnEmp: actor(ids.carol, { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('departments.view', 'ORG', 'role', 'HR'), hold('employees.view', 'OWN', 'role', 'HR')] }),
  // The catalogue baseline: OWN on both, sitting in the Tech department.
  tech: actor(ids.carol, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE'), hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }),
  techTree: actor(ids.head, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'DIRECTOR'), hold('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')],
    relations: { directReportIds: [ids.carol], reportingTreeIds: [ids.carol, ids.dave] },
  }),
  granted: actor(ids.alice, {
    roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE'), hold('employees.view', 'OWN', 'role', 'EMPLOYEE')],
    departmentGrants: [{ permission: 'departments.view', departmentId: D.tech }],
  }),
  grantedWithMembers: actor(ids.alice, {
    roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE'), hold('employees.view', 'OWN', 'role', 'EMPLOYEE')],
    departmentGrants: [{ permission: 'departments.view', departmentId: D.tech }, { permission: 'employees.view', departmentId: D.tech }, { permission: 'employees.manage', departmentId: D.tech }],
  }),
  deptOnlyNoEmployees: actor(ids.carol, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE')] }),
  noView: actor(randomUUID(), { roles: [{ code: 'FINANCE', isProtected: false }] }),
};

// ---------- in-memory database: applies exactly the where clauses it is given ----------
type Where = WhereFragment;
function matchEmployee(e: Emp, where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Where[]).some((w) => matchEmployee(e, w));
    if (key === 'AND') return (cond as Where[]).every((w) => matchEmployee(e, w));
    const value = (e as Record<string, unknown>)[key];
    if (cond !== null && typeof cond === 'object') {
      const c = cond as { in?: unknown[] };
      if (!Array.isArray(c.in)) throw new Error(`unexpected employee where: ${key}`);
      return c.in.includes(value);
    }
    return value === cond; // plain equality, as in { employees: { some: { id: actorId } } }
  });
}
function matchDepartment(d: (typeof DEPARTMENTS)[number], where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Where[]).some((w) => matchDepartment(d, w));
    if (key === 'employees') {
      const some = (cond as { some: Where }).some;
      return EMPLOYEES.some((e) => e.departmentId === d.id && matchEmployee(e, some));
    }
    const c = cond as { in?: unknown[] };
    if (!c || !Array.isArray(c.in)) throw new Error(`unexpected department where: ${key}`);
    return c.in.includes((d as Record<string, unknown>)[key]);
  });
}

type Who = RawActorData | 'unauthenticated' | 'unlinked' | 'unavailable';
function setup(who: Who) {
  const calls: { where: Where; memberWhere: Where | null }[] = [];
  const deps: DepartmentDeps = {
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
        'departments.view',
      ),
    list: async (where, memberWhere) => {
      calls.push({ where, memberWhere });
      return DEPARTMENTS.filter((d) => matchDepartment(d, where)).map((d): DepartmentRow => {
        const head = EMPLOYEES.find((e) => e.id === d.headOfDepartmentId);
        const row: DepartmentRow = {
          id: d.id, name: d.name, code: d.code, description: d.description, isActive: d.isActive,
          headOfDepartment: head ? { id: head.id, name: head.name, designation: head.designation, departmentId: head.departmentId } : null,
        };
        if (memberWhere) row.employees = EMPLOYEES.filter((e) => e.departmentId === d.id && matchEmployee(e, memberWhere)).map(({ id, name, designation, role, status, email }) => ({ id, name, designation, role, status, email }));
        return row;
      });
    },
  };
  return { deps, calls };
}
const get = async (who: Who) => {
  const { deps, calls } = setup(who);
  const response = await handleListDepartments(deps);
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), calls };
};
const deptNames = (body: { name: string }[]) => body.map((d) => d.name).sort();
const memberNames = (body: { name: string; employees: { name: string }[] }[], dept: string) => body.find((d) => d.name === dept)?.employees.map((e) => e.name).sort();

// ---------- tests ----------

test('8.1d: unauthenticated 401, unlinked 403, identity outage 503: no query, fixed message, no-store', async () => {
  for (const [who, status] of [['unauthenticated', 401], ['unlinked', 403], ['unavailable', 503]] as const) {
    const r = await get(who);
    assert.equal(r.status, status);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.calls.length, 0);
  }
  const thrown = await handleListDepartments({ authorize: async () => { throw new Error('boom'); }, list: async () => { throw new Error('must not run'); } });
  assert.equal(thrown.status, 503);
  assert.equal(thrown.headers.get('cache-control'), 'no-store');
});

test('8.1d: an authenticated actor without departments.view is refused (403) before any query', async () => {
  const r = await get(ACTORS.noView);
  assert.equal(r.status, 403);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(Object.keys(r.body), ['error']);
  assert.equal(r.calls.length, 0);
});

test('8.1d: ORG departments.view returns every department; the query is unrestricted', async () => {
  const r = await get(ACTORS.founder);
  assert.equal(r.status, 200);
  assert.deepEqual(deptNames(r.body), ['Ops', 'Sales', 'Tech']);
  assert.deepEqual(r.calls[0].where, {});
});

test('8.1d: OWN returns only the actor\'s own department, through a query on membership of THAT actor', async () => {
  const r = await get(ACTORS.tech);
  assert.deepEqual(deptNames(r.body), ['Tech']);
  assert.deepEqual(r.calls[0].where, { employees: { some: { id: ids.carol } } });
  // A different actor in Sales sees only Sales.
  const sales = await get(actor(ids.bob, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE'), hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }));
  assert.deepEqual(deptNames(sales.body), ['Sales']);
});

test('8.1d: another non-ORG scope fails closed to the actor\'s own department (never the tree\'s departments)', async () => {
  const r = await get(ACTORS.techTree); // departments.view OWN, employees.view REPORTING_TREE
  assert.deepEqual(deptNames(r.body), ['Tech']);
});

test('8.1d: a department access grant adds exactly that department; the department list is the only thing it widens', async () => {
  const r = await get(ACTORS.granted); // Alice (Sales) with a departments.view grant for Tech
  assert.deepEqual(deptNames(r.body), ['Sales', 'Tech']);
  assert.deepEqual(r.calls[0].where, { OR: [{ employees: { some: { id: ids.alice } } }, { id: { in: [D.tech] } }] });
  // The grant is for departments.view only: members of Tech are still filtered by Alice's employees.view (OWN).
  assert.deepEqual(memberNames(r.body, 'Tech'), []);
  assert.deepEqual(memberNames(r.body, 'Sales'), ['Alice']);
});

test('8.1d: membership alone does not broaden anything: ORG departments with OWN employees shows every department but only the actor as a member', async () => {
  const r = await get(ACTORS.orgDeptOwnEmp);
  assert.deepEqual(deptNames(r.body), ['Ops', 'Sales', 'Tech']);
  assert.deepEqual(memberNames(r.body, 'Tech'), ['Carol']);
  assert.deepEqual(memberNames(r.body, 'Sales'), []);
  assert.deepEqual(memberNames(r.body, 'Ops'), []);
  assert.deepEqual(r.calls[0].memberWhere, { id: { in: [ids.carol] } });
});

test('8.1d: members are filtered independently by employees.view scope (tree, own, department grant)', async () => {
  // The tech Director (REPORTING_TREE) sees Carol and Dave, not the other Tech colleagues outside the tree... and himself.
  const tree = await get(ACTORS.techTree);
  assert.deepEqual(memberNames(tree.body, 'Tech'), ['Carol', 'Dave', 'Head']);
  assert.deepEqual(tree.calls[0].memberWhere, { id: { in: [ids.head, ids.carol, ids.dave].sort() } });
  // OWN: only herself.
  assert.deepEqual(memberNames((await get(ACTORS.tech)).body, 'Tech'), ['Carol']);
  // An employees.view department grant for Tech reaches all Tech members (and the actor).
  const grant = await get(ACTORS.grantedWithMembers);
  assert.deepEqual(memberNames(grant.body, 'Tech'), ['Carol', 'Dave', 'Head']);
  assert.deepEqual(grant.calls[0].memberWhere, { OR: [{ id: { in: [ids.alice] } }, { departmentId: { in: [D.tech] } }] });
  // Without employees.view the department is still listed, with no members and no member query.
  const none = await get(ACTORS.deptOnlyNoEmployees);
  assert.deepEqual(deptNames(none.body), ['Tech']);
  assert.deepEqual(none.body[0].employees, []);
  assert.equal(none.calls[0].memberWhere, null);
});

test('8.1d: the department head follows the same independent employees.view rule', async () => {
  // ORG employees.view: heads visible.
  const org = (await get(ACTORS.founder)).body;
  assert.deepEqual(org.find((d: { name: string }) => d.name === 'Tech').headOfDepartment, { id: ids.head, name: 'Head', designation: 'Staff' });
  // OWN employees.view: the head (not the actor) is hidden, but the actor sees themself when they are the head.
  const own = (await get(ACTORS.tech)).body;
  assert.equal(own.find((d: { name: string }) => d.name === 'Tech').headOfDepartment, null);
  assert.ok(!JSON.stringify(own).includes('Head'));
  const sales = (await get(ACTORS.granted)).body;
  assert.deepEqual(sales.find((d: { name: string }) => d.name === 'Sales').headOfDepartment, { id: ids.alice, name: 'Alice', designation: 'Staff' }, 'the actor is the Sales head');
  assert.equal(sales.find((d: { name: string }) => d.name === 'Tech').headOfDepartment, null, 'Tech head is outside Alice\'s employees.view scope');
  // Tree actor sees the Tech head (self); a department grant shows a head inside the granted department only.
  assert.deepEqual((await get(ACTORS.grantedWithMembers)).body.find((d: { name: string }) => d.name === 'Tech').headOfDepartment, { id: ids.head, name: 'Head', designation: 'Staff' });
  // The raw headOfDepartmentId never appears.
  assert.ok(!JSON.stringify(org).includes('headOfDepartmentId'));
});

test('8.1d: member email only with record-level employees.manage', async () => {
  const founder = (await get(ACTORS.founder)).body;
  for (const d of founder) for (const m of d.employees) assert.equal(m.email, `${m.name.toLowerCase()}@mindlyft.example`);
  for (const a of [ACTORS.tech, ACTORS.techTree, ACTORS.orgDeptOwnEmp]) {
    const r = await get(a);
    assert.ok(r.body.every((d: { employees: Record<string, unknown>[] }) => d.employees.every((m) => !('email' in m))));
    assert.ok(!JSON.stringify(r.body).includes('@mindlyft.example'));
  }
  // employees.manage granted for Tech only: Tech members show email, nothing else is visible anyway.
  const grant = (await get(ACTORS.grantedWithMembers)).body;
  assert.ok(grant.find((d: { name: string }) => d.name === 'Tech').employees.every((m: { email?: string }) => typeof m.email === 'string'));
  assert.ok(grant.find((d: { name: string }) => d.name === 'Sales').employees.every((m: Record<string, unknown>) => !('email' in m)), 'Alice has no employees.manage over Sales');
});

test('8.1d: explicit allowlists; no secrets, private fields or nested records', async () => {
  const r = await get(ACTORS.founder);
  for (const d of r.body as Record<string, unknown>[]) {
    assert.deepEqual(Object.keys(d).sort(), ['code', 'description', 'employees', 'headOfDepartment', 'id', 'isActive', 'name']);
    for (const m of d.employees as Record<string, unknown>[]) assert.deepEqual(Object.keys(m).sort(), ['designation', 'email', 'id', 'name', 'role', 'status']);
  }
  const text = JSON.stringify(r.body);
  for (const secret of ['scrypt$', 'passwordHash', 'authUserId', 'internalNotes', 'private', 'headOfDepartmentId', 'departmentId', 'employeeId']) assert.ok(!text.includes(secret), secret);
  // The database select never reads sensitive columns or nested records governed by other permissions.
  const sel = departmentSelect({ id: { in: [] } });
  assert.deepEqual(Object.keys(sel).sort(), ['code', 'description', 'employees', 'headOfDepartment', 'id', 'isActive', 'name']);
  assert.deepEqual(Object.keys(MEMBER_SELECT).sort(), ['designation', 'email', 'id', 'name', 'role', 'status']);
  for (const forbidden of ['tasks', 'salesTargets', 'accessGrants', 'headOfDepartmentId']) assert.ok(!(forbidden in sel), forbidden);
  assert.ok(!('employees' in departmentSelect(null)), 'no members are selected without employees.view');
});

test('8.1d: a database failure is a fixed 503 with no-store; every response is no-store', async () => {
  const { deps } = setup(ACTORS.founder);
  const failed = await handleListDepartments({ ...deps, list: async () => { throw new Error('connection to db.internal:5432 failed for user awfishub_dev'); } });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: DEPARTMENT_ERRORS.unavailable });
  for (const response of [failed, await handleListDepartments(deps), await handleListDepartments(setup('unauthenticated').deps), await handleListDepartments(setup(ACTORS.noView).deps)]) {
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});
