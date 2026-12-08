// Run: node --import tsx --test src/lib/department-mutations.test.ts
// Milestone 8.1f-1: POST /api/departments. Offline: identity and RBAC data feed the REAL 7C core (authorizePermission);
// the in-memory database enforces the unique name/code constraints with P2002, rolls a failed transaction back, and can
// inject a concurrent conflict or an audit failure. No PostgreSQL is used; the real Prisma query is NOT PostgreSQL-tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  CREATE_FIELDS,
  createDepartment,
  DEPARTMENT_LIMITS,
  DEPARTMENT_MUTATION_ERRORS,
  handleCreateDepartment,
  validateCreate,
  type CreateDeps,
  type DepartmentDb,
  type DepartmentTx,
} from './department-mutations';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';

const ORIGIN = 'http://localhost:3000';
const ACTOR = {
  founder: randomUUID(), elevated: randomUUID(), admin: randomUUID(), hr: randomUUID(), manager: randomUUID(),
  employee: randomUUID(), opsHead: randomUUID(), finance: randomUUID(),
};
const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const MANAGE = (code: string, source: RawHolding['source'] = 'role') => hold('departments.manage', 'ORG', source, code);
const ACTORS: Record<string, RawActorData> = {
  founder: actor(ACTOR.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [MANAGE('FOUNDER')] }),
  elevated: actor(ACTOR.elevated, { roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }], holdings: [MANAGE('ELEVATED_DIRECTOR', 'bundle')] }),
  admin: actor(ACTOR.admin, { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [MANAGE('ADMIN'), hold('employees.manage', 'ORG', 'role', 'ADMIN')] }),
  hr: actor(ACTOR.hr, { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.manage', 'ORG', 'role', 'HR'), hold('departments.view', 'OWN', 'role', 'HR')] }),
  manager: actor(ACTOR.manager, { roles: [{ code: 'MANAGER', isProtected: false }], holdings: [hold('employees.view', 'DIRECT_REPORTS', 'role', 'MANAGER')] }),
  employee: actor(ACTOR.employee, { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.view', 'OWN', 'role', 'EMPLOYEE')] }),
  opsHead: actor(ACTOR.opsHead, { roles: [{ code: 'OPERATIONS_HEAD', isProtected: false }], holdings: [hold('leave.view', 'ORG', 'role', 'OPERATIONS_HEAD')] }),
  finance: actor(ACTOR.finance, { roles: [{ code: 'FINANCE', isProtected: false }], holdings: [hold('finance.view', 'ORG', 'grant', null)] }),
  // Not ORG: a department-scoped or OWN-scoped departments.manage must NOT create departments.
  manageOwn: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('departments.manage', 'OWN', 'role', 'EMPLOYEE')] }),
  manageGrantOnly: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'departments.manage', departmentId: randomUUID() }] }),
  // Contradictory RBAC data (a holding from a role the actor does not hold) must fail closed.
  inconsistent: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [MANAGE('ADMIN')] }),
};

// ---------- in-memory database ----------

type Dept = { id: string; name: string; code: string; description: string | null; isActive: boolean; headOfDepartmentId: string | null };
type Audit = { userId: string | null; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };
const p2002 = () => Object.assign(new Error('Unique constraint failed on the fields: (`code`)'), { code: 'P2002', meta: { target: ['code'] } });

function createFakeDb(initial: Dept[] = []) {
  const state = { departments: initial.map((d) => ({ ...d })), audits: [] as Audit[] };
  const hooks: { beforeCreate?: () => void; failAudit?: boolean; failCreate?: boolean } = {};
  const calls = { transactions: 0 };
  const db: DepartmentDb = {
    $transaction: async (fn) => {
      calls.transactions++;
      const undo: (() => void)[] = [];
      const tx = {
        department: {
          create: async ({ data, select }: { data: Omit<Dept, 'id'>; select: Record<string, boolean> }) => {
            if (hooks.failCreate) throw new Error('database unavailable: password authentication failed for user x');
            if (hooks.beforeCreate) { const h = hooks.beforeCreate; hooks.beforeCreate = undefined; h(); }
            if (state.departments.some((d) => d.name === data.name || d.code === data.code)) throw p2002();
            const row: Dept = { id: randomUUID(), ...data };
            state.departments.push(row);
            undo.push(() => state.departments.splice(state.departments.indexOf(row), 1));
            return Object.fromEntries(Object.keys(select).map((k) => [k, (row as Record<string, unknown>)[k]]));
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
      } as unknown as DepartmentTx;
      try {
        return await fn(tx);
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        throw error;
      }
    },
  };
  return { db, state, hooks, calls };
}

// ---------- request helpers ----------

type Init = { method?: string; body?: string; headers?: Record<string, string> };
const req = ({ method = 'POST', body, headers = {} }: Init = {}) =>
  new Request(`${ORIGIN}/api/departments`, { method, body, headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers } });
const jsonReq = (payload: unknown, init: Init = {}) => req({ ...init, body: JSON.stringify(payload) });

type Who = RawActorData | 'unauthenticated' | 'unlinked' | 'unavailable';
function setup(who: Who, fake = createFakeDb()) {
  const commands: unknown[] = [];
  const deps: CreateDeps = {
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
        'departments.manage',
      ),
    create: (command) => { commands.push(command); return createDepartment(fake.db, command); },
  };
  return { deps, fake, commands };
}
const post = async (who: Who, request: Request, fake?: ReturnType<typeof createFakeDb>) => {
  const s = setup(who, fake);
  const response = await handleCreateDepartment(request, s.deps);
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), ...s };
};
const VALID = { name: 'Research & Development', code: 'rnd', description: 'Product research' };

// ---------- authorization ----------

test('8.1f-1: unauthenticated 401, unlinked 403, identity outage 503: nothing is read or written, no-store', async () => {
  for (const [who, status] of [['unauthenticated', 401], ['unlinked', 403], ['unavailable', 503]] as const) {
    const r = await post(who, req({ body: '{ this is not json' })); // even a malformed body: authorization is first
    assert.equal(r.status, status);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.equal(r.commands.length + r.fake.calls.transactions, 0);
  }
});

test('8.1f-1: Employee, Manager, HR, Operations Head, Finance and non-ORG managers are denied (403) before the body is even read', async () => {
  for (const name of ['employee', 'manager', 'hr', 'opsHead', 'finance', 'manageOwn', 'manageGrantOnly'] as const) {
    const r = await post(ACTORS[name], req({ body: '{ this is not json' }));
    assert.equal(r.status, 403, name);
    assert.equal(r.cache, 'no-store');
    assert.equal(r.fake.calls.transactions, 0, `${name}: no transaction`);
    assert.equal(r.fake.state.departments.length + r.fake.state.audits.length, 0);
  }
});

test('8.1f-1: inconsistent RBAC data fails closed (500), writing nothing', async () => {
  const r = await post(ACTORS.inconsistent, jsonReq(VALID));
  assert.equal(r.status, 500);
  assert.equal(r.fake.calls.transactions, 0);
});

test('8.1f-1: Founder, ELEVATED_DIRECTOR and Admin (the actual ORG grants) may create; the audit names the verified actor', async () => {
  for (const [name, id] of [['founder', ACTOR.founder], ['elevated', ACTOR.elevated], ['admin', ACTOR.admin]] as const) {
    const fake = createFakeDb();
    const r = await post(ACTORS[name], jsonReq({ name: `Dept ${name}`, code: name }, { headers: { 'x-forwarded-for': '198.51.100.7' } }), fake);
    assert.equal(r.status, 201, name);
    assert.equal(fake.state.audits.length, 1);
    assert.equal(fake.state.audits[0].userId, id);
    assert.equal(fake.state.audits[0].ipAddress, '198.51.100.7');
  }
});

test('8.1f-1: the actor and the head can never come from the body', async () => {
  for (const extra of [{ actorId: randomUUID() }, { userId: randomUUID() }, { headOfDepartmentId: randomUUID() }, { createdById: randomUUID() }]) {
    const r = await post(ACTORS.founder, jsonReq({ ...VALID, ...extra }));
    assert.equal(r.status, 400);
    assert.equal(r.commands.length, 0);
  }
});

// ---------- validation ----------

test('8.1f-1: a valid request normalizes the code, defaults to active, has no head and returns only the allowlist', async () => {
  const fake = createFakeDb();
  const r = await post(ACTORS.founder, jsonReq(VALID), fake);
  assert.equal(r.status, 201);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(Object.keys(r.body).sort(), ['code', 'description', 'headOfDepartment', 'id', 'isActive', 'name']);
  assert.deepEqual({ ...r.body, id: 'x' }, { id: 'x', name: 'Research & Development', code: 'RND', description: 'Product research', isActive: true, headOfDepartment: null });
  const stored = fake.state.departments[0];
  assert.deepEqual({ ...stored, id: 'x' }, { id: 'x', name: 'Research & Development', code: 'RND', description: 'Product research', isActive: true, headOfDepartmentId: null });
  assert.equal((r.commands[0] as { code: string }).code, 'RND');
  for (const leaked of ['employees', 'accessGrants', 'headOfDepartmentId', 'createdAt', 'passwordHash']) assert.ok(!(leaked in r.body));
});

test('8.1f-1: description is optional (omitted, null, empty or whitespace stores no description); values are trimmed', async () => {
  for (const payload of [{ name: 'A1', code: 'AA' }, { name: 'A1', code: 'AA', description: null }, { name: 'A1', code: 'AA', description: '' }, { name: 'A1', code: 'AA', description: '   ' }]) {
    const r = await post(ACTORS.founder, jsonReq(payload));
    assert.equal(r.status, 201);
    assert.equal(r.body.description, null);
  }
  const trimmed = await post(ACTORS.founder, jsonReq({ name: '  Padded Name  ', code: '  pad_1  ', description: '  keep me  ' }));
  assert.deepEqual([trimmed.body.name, trimmed.body.code, trimmed.body.description], ['Padded Name', 'PAD_1', 'keep me']);
});

test('8.1f-1: missing, empty, whitespace-only and wrongly typed name/code are rejected with field messages and no write', async () => {
  const bad: unknown[] = [
    {}, { code: 'OK' }, { name: 'Ok' },
    { name: '', code: 'OK' }, { name: '   ', code: 'OK' }, { name: 'Ok', code: '' }, { name: 'Ok', code: '   ' },
    { name: 5, code: 'OK' }, { name: 'Ok', code: 5 }, { name: null, code: 'OK' }, { name: ['x'], code: 'OK' }, { name: { a: 1 }, code: 'OK' },
    { name: 'x'.repeat(DEPARTMENT_LIMITS.nameMax + 1), code: 'OK' }, { name: 'Ok', code: 'A'.repeat(DEPARTMENT_LIMITS.codeMax + 1) },
    { name: 'Bad\u0000name', code: 'OK' }, { name: 'Ok', code: 'OK', description: 7 }, { name: 'Ok', code: 'OK', description: 'x'.repeat(DEPARTMENT_LIMITS.descriptionMax + 1) },
    { name: 'Ok', code: 'OK', description: 'a\u0007b' },
  ];
  for (const payload of bad) {
    const fake = createFakeDb();
    const r = await post(ACTORS.founder, jsonReq(payload), fake);
    assert.equal(r.status, 400, JSON.stringify(payload).slice(0, 80));
    assert.equal(r.cache, 'no-store');
    assert.ok(r.body.fields && Object.keys(r.body.fields).length > 0);
    assert.equal(fake.calls.transactions, 0);
  }
});

test('8.1f-1: the code pattern: accepts the existing codes, rejects punctuation, spaces, leading digit/underscore and one character', async () => {
  for (const code of ['SALES_BD', 'HR_ADMIN', 'TECH_DEV', 'OPS', 'MKTG', 'A1', 'a_b', 'X'.repeat(32)]) assert.ok(validateCreate({ name: 'N', code }).ok, code);
  for (const code of ['A', '1AB', '_AB', 'A B', 'A-B', 'A.B', 'ÄB', 'A/B', "A'B", 'A;B', 'X'.repeat(33)]) assert.equal(validateCreate({ name: 'N', code }).ok, false, code);
});

test('8.1f-1: unknown and protected fields are rejected, never ignored', async () => {
  for (const extra of [{ id: randomUUID() }, { isActive: false }, { headOfDepartmentId: null }, { createdAt: '2026-01-01' }, { updatedAt: 'x' }, { employees: [] }, { accessGrants: [] }, { role: 'FOUNDER' }, { employeeId: 'x' }, { departmentId: 'x' }, { extra: 1 }, { __proto__x: 1 }]) {
    const r = await post(ACTORS.founder, jsonReq({ ...VALID, ...extra }));
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.deepEqual(r.body.fields, Object.keys(extra), 'the rejected field is named');
    assert.equal(r.commands.length, 0);
  }
  const proto = await post(ACTORS.founder, req({ body: '{"name":"N","code":"NN","__proto__":{"isActive":false}}' }));
  assert.equal(proto.status, 400);
  assert.equal(({} as Record<string, unknown>).isActive, undefined);
  assert.deepEqual([...CREATE_FIELDS], ['name', 'code', 'description']);
});

test('8.1f-1: request hygiene: cross-origin 403, wrong content type 415, oversized 413, malformed JSON 400, non-object 400', async () => {
  const crossSite: Record<string, string>[] = [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: ORIGIN, 'sec-fetch-site': 'cross-site' }];
  for (const headers of crossSite) {
    const r = await post(ACTORS.founder, jsonReq(VALID, { headers }));
    assert.equal(r.status, 403);
    assert.equal(r.commands.length + r.fake.calls.transactions, 0, 'refused before identity resolution');
  }
  assert.equal((await post(ACTORS.founder, req({ body: JSON.stringify(VALID), headers: { 'content-type': 'text/plain' } }))).status, 415);
  assert.equal((await post(ACTORS.founder, jsonReq({ ...VALID, description: 'x'.repeat(5000) }))).status, 413);
  assert.equal((await post(ACTORS.founder, req({ body: '{"name":' }))).status, 400);
  for (const body of ['[]', '"text"', '5', 'null', 'true', '']) assert.equal((await post(ACTORS.founder, req({ body }))).status, 400, body);
  for (const r of [await post(ACTORS.founder, req({ body: '{"name":' })), await post(ACTORS.founder, req({ body: '[]' }))]) assert.equal(r.cache, 'no-store');
});

// ---------- database and transaction ----------

test('8.1f-1: duplicate name and duplicate code return 409 with one fixed message and no second row, audit or leak', async () => {
  const fake = createFakeDb([{ id: randomUUID(), name: 'Sales', code: 'SALES', description: null, isActive: true, headOfDepartmentId: null }]);
  for (const payload of [{ name: 'Sales', code: 'NEWCODE' }, { name: 'Other', code: 'sales' }, { name: 'Sales', code: 'SALES' }]) {
    const r = await post(ACTORS.admin, jsonReq(payload), fake);
    assert.equal(r.status, 409);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(r.body, { error: DEPARTMENT_MUTATION_ERRORS.duplicate });
  }
  assert.equal(fake.state.departments.length, 1);
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-1: a concurrent creator that wins between the request and the insert still produces a clean 409 (database-enforced)', async () => {
  const fake = createFakeDb();
  fake.hooks.beforeCreate = () => { fake.state.departments.push({ id: randomUUID(), name: 'Rival', code: 'RND', description: null, isActive: true, headOfDepartmentId: null }); };
  const r = await post(ACTORS.founder, jsonReq({ name: 'Research', code: 'rnd' }), fake);
  assert.equal(r.status, 409);
  assert.equal(fake.state.departments.length, 1, 'only the rival exists');
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-1: the department and its audit row are one transaction: an audit failure rolls the department back (503)', async () => {
  const fake = createFakeDb();
  fake.hooks.failAudit = true;
  const r = await post(ACTORS.founder, jsonReq(VALID), fake);
  assert.deepEqual(r, { ...r, status: 503, body: { error: DEPARTMENT_MUTATION_ERRORS.unavailable } });
  assert.equal(fake.state.departments.length, 0, 'no department without its audit row');
  assert.equal(fake.state.audits.length, 0);
});

test('8.1f-1: a database failure is a fixed 503: no database text, no stack, no-store', async () => {
  const fake = createFakeDb();
  fake.hooks.failCreate = true;
  const r = await post(ACTORS.founder, jsonReq(VALID), fake);
  assert.equal(r.status, 503);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(r.body, { error: DEPARTMENT_MUTATION_ERRORS.unavailable });
  assert.ok(!JSON.stringify(r.body).includes('password') && !JSON.stringify(r.body).includes('authentication'));
  const thrown = await handleCreateDepartment(jsonReq(VALID), { authorize: async () => { throw new Error('boom'); }, create: async () => { throw new Error('must not run'); } });
  assert.equal(thrown.status, 503);
});

test('8.1f-1: the audit row: entity Department, action DEPARTMENT_CREATE, creation details only, explicit IP, no secrets; none when rejected', async () => {
  const fake = createFakeDb();
  const ok = await post(ACTORS.admin, jsonReq(VALID), fake);
  assert.equal(ok.status, 201);
  const [audit] = fake.state.audits;
  assert.deepEqual({ ...audit, details: JSON.parse(audit.details) }, {
    userId: ACTOR.admin, action: 'DEPARTMENT_CREATE', entity: 'Department', entityId: ok.body.id, ipAddress: null,
    details: { name: 'Research & Development', code: 'RND', description: 'Product research' },
  });
  for (const rejected of [jsonReq({ name: '', code: 'X1' }), jsonReq({ ...VALID, id: randomUUID() }), jsonReq(VALID, { headers: { origin: 'https://evil.example' } })]) {
    await post(ACTORS.admin, rejected, fake);
  }
  await post(ACTORS.employee, jsonReq({ name: 'Nope', code: 'NOPE' }), fake);
  assert.equal(fake.state.audits.length, 1, 'rejected requests add no audit row');
  assert.equal(fake.state.departments.length, 1);
});

test('8.1f-1: a thrown database error never reaches the client: exact fixed body, no message, no stack', async () => {
  const leaky = new Error('relation "Department" password authentication failed for user awfishub_dev');
  leaky.stack = `Error: ${leaky.message}\n    at createDepartment (/srv/lib/department-mutations.ts:10:5)`;
  const response = await handleCreateDepartment(jsonReq(VALID), { authorize: setup(ACTORS.founder).deps.authorize, create: async () => { throw leaky; } });
  const text = await response.text();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(text, JSON.stringify({ error: DEPARTMENT_MUTATION_ERRORS.unavailable }));
  for (const fragment of ['password', 'relation', 'awfishub_dev', 'department-mutations.ts', '    at ']) assert.ok(!text.includes(fragment), fragment);
});
