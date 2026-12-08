// Run: node --import tsx --test src/lib/reporting-mutations.test.ts
// Milestone 8.1j: PATCH /api/employees/[id]/reporting. Identity and RBAC data feed the REAL 7C core. The in-memory database
// answers the tagged lock statements and models PostgreSQL row locks (FOR SHARE / FOR UPDATE): conflicting requests WAIT
// for the holder to finish, and a wait cycle aborts one transaction with 40P01, as PostgreSQL does. Rolled-back writes are
// undone. A model of the locking strategy, NOT a PostgreSQL test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  handleUpdateReportingLine,
  parseReportingBody,
  REPORTING_ERRORS,
  REPORTING_MAX_DEPTH,
  updateReportingLine,
} from './reporting-mutations';
import type { EmployeeDb, EmployeeTx } from './employee-mutations';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';

const ORIGIN = 'http://localhost:3000';
const DEPT = randomUUID();
const E = {
  founder: randomUUID(), member: randomUUID(), member2: randomUUID(), mgr: randomUUID(), mgr2: randomUUID(), dir: randomUUID(),
  dirMgr: randomUUID(), plain: randomUUID(), goneMgr: randomUUID(), goneDir: randomUUID(), revokedMgr: randomUUID(),
};

// ---------- actors ----------
const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const actor = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const view = (scope: string, code: string) => hold('employees.view', scope, 'role', code);
const ACTORS: Record<string, RawActorData> = {
  founder: actor(E.founder, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [hold('hierarchy.manage', 'ORG', 'role', 'FOUNDER'), view('ORG', 'FOUNDER')] }),
  elevated: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }], holdings: [hold('hierarchy.manage', 'ORG', 'bundle', 'ELEVATED_DIRECTOR')] }),
  admin: actor(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [hold('hierarchy.manage', 'ORG', 'role', 'ADMIN'), view('ORG', 'ADMIN')] }),
  // HR holds employees.manage and hierarchy.view at ORG: neither substitutes for hierarchy.manage.
  hr: actor(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.manage', 'ORG', 'role', 'HR'), hold('hierarchy.view', 'ORG', 'role', 'HR'), view('ORG', 'HR')] }),
  director: actor(randomUUID(), { roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [hold('hierarchy.view', 'REPORTING_TREE', 'role', 'DIRECTOR')] }),
  manager: actor(randomUUID(), { roles: [{ code: 'MANAGER', isProtected: false }], holdings: [view('DIRECT_REPORTS', 'MANAGER')] }),
  opsHead: actor(randomUUID(), { roles: [{ code: 'OPERATIONS_HEAD', isProtected: false }], holdings: [hold('leave.view', 'ORG', 'role', 'OPERATIONS_HEAD')] }),
  employee: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [view('OWN', 'EMPLOYEE')] }),
  // A department grant of hierarchy.manage, and an explicit grant narrower than ORG: neither is enough.
  deptGrant: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], departmentGrants: [{ permission: 'hierarchy.manage', departmentId: DEPT }] }),
  narrowGrant: actor(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('hierarchy.manage', 'REPORTING_TREE', 'grant', null)] }),
};
const ALLOWED = ['founder', 'elevated', 'admin'];
const DENIED = ['hr', 'director', 'manager', 'opsHead', 'employee', 'deptGrant', 'narrowGrant'];

// ---------- in-memory database with row locks ----------
type Emp = { id: string; employeeId: string; name: string; email: string; avatarUrl: string | null; designation: string; role: string; status: string; joiningDate: Date; departmentId: string | null; reportingManagerId: string | null; reportingDirectorId: string | null };
type Audit = { userId: string; action: string; entity: string; entityId: string; details: string; ipAddress: string | null };
const emp = (id: string, name: string, over: Partial<Emp> = {}): Emp => ({
  id, employeeId: `ML-${name.slice(0, 4).toUpperCase()}`, name, email: `${name.toLowerCase()}@x.example`, avatarUrl: null, designation: 'Staff',
  role: 'EMPLOYEE', status: 'ACTIVE', joiningDate: new Date('2025-01-01T00:00:00Z'), departmentId: DEPT, reportingManagerId: null, reportingDirectorId: null, ...over,
});
const deadlock = () => Object.assign(new Error('Raw query failed. Code: `40P01`. deadlock detected'), { code: 'P2010', meta: { code: '40P01' } });

/** Shared (S) / exclusive (X) row locks held until commit or rollback; waits, and aborts a wait cycle with 40P01. */
class LockManager {
  private held = new Map<string, { tx: number; mode: 'S' | 'X' }[]>();
  private waitingOn = new Map<number, string>();
  private wakers: (() => void)[] = [];
  async acquire(tx: number, key: string, mode: 'S' | 'X') {
    for (;;) {
      const holders = this.held.get(key) ?? [];
      const blockers = holders.filter((h) => h.tx !== tx && (mode === 'X' || h.mode === 'X')).map((h) => h.tx);
      if (blockers.length === 0) {
        const mine = holders.find((h) => h.tx === tx);
        if (mine) { if (mode === 'X') mine.mode = 'X'; } else holders.push({ tx, mode });
        this.held.set(key, holders);
        return;
      }
      if (this.reaches(blockers, tx)) throw deadlock();
      this.waitingOn.set(tx, key);
      await new Promise<void>((resolve) => this.wakers.push(resolve));
      this.waitingOn.delete(tx);
    }
  }
  /** Does any of `txs` (transitively) wait for a lock held by `me`? */
  private reaches(txs: number[], me: number): boolean {
    const seen = new Set<number>();
    const queue = [...txs];
    while (queue.length) {
      const t = queue.shift()!;
      if (seen.has(t)) continue;
      seen.add(t);
      const key = this.waitingOn.get(t);
      if (!key) continue;
      for (const h of this.held.get(key) ?? []) { if (h.tx === me) return true; queue.push(h.tx); }
    }
    return false;
  }
  release(tx: number) {
    this.held.forEach((holders, key) => this.held.set(key, holders.filter((h) => h.tx !== tx)));
    const wake = this.wakers.splice(0);
    for (const w of wake) w();
  }
}

function createFakeDb() {
  const state = {
    employees: [
      emp(E.founder, 'Founder', { departmentId: null }),
      emp(E.member, 'Member', { reportingManagerId: E.mgr, reportingDirectorId: E.dir }),
      emp(E.member2, 'Member2'),
      emp(E.mgr, 'Mgr', { reportingDirectorId: E.dir }),
      emp(E.mgr2, 'Mgr2'),
      emp(E.dir, 'Dir'),
      emp(E.dirMgr, 'DirMgr'),
      emp(E.plain, 'Plain'),
      emp(E.goneMgr, 'GoneMgr', { status: 'INACTIVE' }),
      emp(E.goneDir, 'GoneDir', { status: 'ON_LEAVE' }),
      emp(E.revokedMgr, 'RevokedMgr', { role: 'MANAGER' }), // legacy Employee.role says MANAGER: must be ignored
    ],
    // Active RBAC roles (EmployeeRole rows with rbac_is_active); legacy Employee.role is never consulted.
    roles: new Map<string, Set<string>>([
      [E.founder, new Set(['FOUNDER'])], [E.mgr, new Set(['MANAGER'])], [E.mgr2, new Set(['MANAGER'])], [E.dir, new Set(['DIRECTOR'])],
      [E.dirMgr, new Set(['DIRECTOR', 'MANAGER'])], [E.goneMgr, new Set(['MANAGER'])], [E.goneDir, new Set(['DIRECTOR'])], [E.member, new Set(['MANAGER'])],
      [E.member2, new Set(['MANAGER', 'DIRECTOR'])],
    ]),
    founders: new Set<string>([E.founder]),
    audits: [] as Audit[],
  };
  const hooks: { failAudit?: boolean; abort?: boolean } = {};
  const log = { transactions: 0, raw: [] as string[], updates: [] as Record<string, unknown>[] };
  const locks = new LockManager();
  let nextTx = 1;
  const find = (id: unknown) => state.employees.find((x) => x.id === id);
  const detail = (e: Emp) => {
    const m = find(e.reportingManagerId);
    return {
      id: e.id, employeeId: e.employeeId, name: e.name, email: e.email, avatarUrl: e.avatarUrl, designation: e.designation, role: e.role, status: e.status,
      joiningDate: e.joiningDate, departmentId: e.departmentId, department: e.departmentId ? { id: e.departmentId, name: 'Dept' } : null,
      reportingManager: m ? { id: m.id, name: m.name, designation: m.designation, departmentId: m.departmentId } : null,
    };
  };
  const db: EmployeeDb = {
    $transaction: async (fn) => {
      log.transactions++;
      const txId = nextTx++;
      const undo: (() => void)[] = [];
      const lockAll = async (ids: string[], mode: 'S' | 'X') => { for (const id of ids) await locks.acquire(txId, id, mode); };
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          await Promise.resolve(); // let a concurrent transaction interleave
          const tag = strings.join('?').match(/\/\* ([a-z:-]+) \*\//)?.[1];
          log.raw.push(String(tag));
          if (tag === 'reporting:target-lock') {
            await lockAll([values[0] as string], 'X');
            const e = find(values[0]);
            return e ? [{ id: e.id, status: e.status, isFounder: state.founders.has(e.id), reportingManagerId: e.reportingManagerId, reportingDirectorId: e.reportingDirectorId }] : [];
          }
          if (tag === 'reporting:candidate-lock' || tag === 'reporting:ancestor-lock') {
            const ids = values[0] as string[];
            assert.deepEqual(ids, [...ids].sort(), 'locked in ascending id order');
            await lockAll(ids.filter((id) => find(id)), 'S');
            const rows = ids.map(find).filter((e): e is Emp => !!e);
            return tag === 'reporting:candidate-lock'
              ? rows.map((e) => ({ id: e.id, status: e.status }))
              : rows.map((e) => ({ id: e.id, reportingManagerId: e.reportingManagerId, reportingDirectorId: e.reportingDirectorId }));
          }
          if (tag === 'reporting:role-lock') {
            const [employeeId, role] = values as [string, string];
            await locks.acquire(txId, `role:${employeeId}:${role}`, 'S');
            return state.roles.get(employeeId)?.has(role) ? [{ id: `${employeeId}:${role}` }] : [];
          }
          throw new Error(`unexpected raw query ${tag}`);
        },
        employee: {
          update: async ({ where, data }: { where: { id: string }; data: Partial<Emp> }) => {
            await locks.acquire(txId, where.id, 'X');
            const e = find(where.id)!;
            const before = { ...e };
            Object.assign(e, data);
            log.updates.push({ ...data });
            undo.push(() => Object.assign(e, before));
            return { id: e.id };
          },
          findUniqueOrThrow: async ({ where }: { where: { id: string } }) => detail(find(where.id)!),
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
        locks.release(txId);
        return result;
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        locks.release(txId);
        throw error;
      }
    },
  };
  return { db, state, hooks, log };
}

// ---------- harness ----------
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
    'hierarchy.manage',
  );
type Init = { body?: string; headers?: Record<string, string> };
async function patch(who: Who, id: string, payload: unknown, fake = createFakeDb(), init: Init = {}) {
  const request = new Request(`${ORIGIN}/api/employees/${id}/reporting`, {
    method: 'PATCH', body: init.body ?? JSON.stringify(payload),
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const response = await handleUpdateReportingLine(request, id, { authorize: authorizeAs(who), update: (c) => updateReportingLine(fake.db, c) });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), fake };
}
const person = (fake: ReturnType<typeof createFakeDb>, id: string) => fake.state.employees.find((e) => e.id === id)!;
const untouched = (fake: ReturnType<typeof createFakeDb>) => fake.log.updates.length === 0 && fake.state.audits.length === 0;

// ========================= authorization =========================

test('8.1j reporting: FOUNDER, ELEVATED_DIRECTOR and ADMIN (hierarchy.manage ORG) change a reporting line', async () => {
  for (const name of ALLOWED) {
    const r = await patch(ACTORS[name], E.member, { reportingManagerId: E.mgr2 });
    assert.equal(r.status, 200, name);
    assert.equal(r.cache, 'no-store');
    assert.equal(person(r.fake, E.member).reportingManagerId, E.mgr2);
    assert.equal(person(r.fake, E.member).reportingDirectorId, E.dir, 'omitted line preserved');
    assert.equal(r.fake.state.audits.length, 1);
  }
});

test('8.1j reporting: HR, DIRECTOR, MANAGER, OPERATIONS_HEAD, EMPLOYEE, a department grant and a non-ORG grant get 403; nothing touched', async () => {
  for (const name of DENIED) {
    const r = await patch(ACTORS[name], E.member, { reportingManagerId: E.mgr2 }, undefined, { body: '{ broken' });
    assert.equal(r.status, 403, name);
    assert.equal(r.cache, 'no-store');
    assert.equal(r.fake.log.transactions, 0, name);
  }
});

test('8.1j reporting: unauthenticated 401, outage 503, cross-site 403 before identity', async () => {
  assert.equal((await patch('unauthenticated', E.member, { reportingManagerId: E.mgr2 })).status, 401);
  assert.equal((await patch('unavailable', E.member, { reportingManagerId: E.mgr2 })).status, 503);
  const cross = await patch(ACTORS.founder, E.member, { reportingManagerId: E.mgr2 }, undefined, { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
  assert.equal(cross.status, 403);
  assert.equal(cross.fake.log.transactions, 0);
});

test('8.1j reporting: Founder record: ELEVATED_DIRECTOR and ADMIN refused (403); the Founder may change their own', async () => {
  for (const name of ['elevated', 'admin']) {
    const r = await patch(ACTORS[name], E.founder, { reportingDirectorId: E.dir });
    assert.equal(r.status, 403, name);
    assert.ok(untouched(r.fake));
  }
  assert.equal((await patch(ACTORS.founder, E.founder, { reportingDirectorId: E.dir })).status, 200);
});

// ========================= request contract =========================

test('8.1j reporting: unknown and protected fields, empty body and malformed values are rejected (400) before any transaction', async () => {
  for (const key of ['status', 'departmentId', 'name', 'employeeId', 'roles', 'scope', 'authUserId', 'reportingManager', '__proto__']) {
    const r = await patch(ACTORS.admin, E.member, null, undefined, { body: `{"reportingManagerId":null,${JSON.stringify(key)}:"x"}` });
    assert.equal(r.status, 400, key);
    assert.equal(r.body.error, REPORTING_ERRORS.invalidFields);
    assert.deepEqual(r.body.fields, [key]);
    assert.equal(r.fake.log.transactions, 0);
  }
  for (const [label, body] of [['empty', '{}'], ['array', '[]'], ['null', 'null'], ['string', '"x"'], ['malformed', '{ broken'],
    ['not uuid', '{"reportingManagerId":"abc"}'], ['number', '{"reportingDirectorId":5}'], ['empty string', '{"reportingManagerId":""}'],
    ['object', '{"reportingManagerId":{"id":"x"}}']] as const) {
    const r = await patch(ACTORS.admin, E.member, null, undefined, { body });
    assert.equal(r.status, 400, label);
    assert.equal(r.fake.log.transactions, 0, label);
  }
  assert.equal((await patch(ACTORS.admin, E.member, {})).body.error, REPORTING_ERRORS.empty);
  assert.equal((await patch(ACTORS.admin, E.member, null, undefined, { body: 'x', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await patch(ACTORS.admin, E.member, null, undefined, { body: JSON.stringify({ reportingManagerId: 'x'.repeat(3000) }) })).status, 413);
  const parsed = parseReportingBody({ reportingManagerId: null, reportingDirectorId: E.dir });
  assert.deepEqual(parsed.ok && parsed.patch, { reportingManagerId: null, reportingDirectorId: E.dir });
});

test('8.1j reporting: invalid target UUID 404 (no transaction); nonexistent target 404', async () => {
  const bad = await patch(ACTORS.admin, 'not-a-uuid', { reportingManagerId: E.mgr });
  assert.equal(bad.status, 404);
  assert.equal(bad.fake.log.transactions, 0);
  const missing = await patch(ACTORS.admin, randomUUID(), { reportingManagerId: E.mgr });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, REPORTING_ERRORS.employeeNotFound);
});

// ========================= reporting validation =========================

test('8.1j reporting: proposed manager/director must exist (404), be ACTIVE (409) and hold the active RBAC role (409); legacy role ignored', async () => {
  const cases: [string, Record<string, string>, number, string][] = [
    ['missing manager', { reportingManagerId: randomUUID() }, 404, REPORTING_ERRORS.reportingNotFound],
    ['missing director', { reportingDirectorId: randomUUID() }, 404, REPORTING_ERRORS.reportingNotFound],
    ['inactive manager', { reportingManagerId: E.goneMgr }, 409, REPORTING_ERRORS.reportingInactive],
    ['on-leave director', { reportingDirectorId: E.goneDir }, 409, REPORTING_ERRORS.reportingInactive],
    ['director without DIRECTOR role', { reportingDirectorId: E.mgr }, 409, REPORTING_ERRORS.reportingRole],
    ['manager without MANAGER role', { reportingManagerId: E.dir }, 409, REPORTING_ERRORS.reportingRole],
    ['legacy Employee.role only', { reportingManagerId: E.revokedMgr }, 409, REPORTING_ERRORS.reportingRole],
    ['no role at all', { reportingManagerId: E.plain }, 409, REPORTING_ERRORS.reportingRole],
  ];
  for (const [label, payload, status, error] of cases) {
    const r = await patch(ACTORS.admin, E.member, payload);
    assert.equal(r.status, status, label);
    assert.equal(r.body.error, error, label);
    assert.deepEqual(r.body.fields, Object.keys(payload), label);
    assert.ok(untouched(r.fake), label);
  }
  // Both lines are validated independently: a valid manager does not carry an invalid director.
  const mixed = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr2, reportingDirectorId: E.mgr });
  assert.equal(mixed.status, 409);
  assert.deepEqual(mixed.body.fields, ['reportingDirectorId']);
  assert.ok(untouched(mixed.fake));
  // An employee holding both roles may fill both lines.
  assert.equal((await patch(ACTORS.admin, E.member, { reportingManagerId: E.dirMgr, reportingDirectorId: E.dirMgr })).status, 200);
});

test('8.1j reporting: self-reporting is refused for either line (400)', async () => {
  for (const field of ['reportingManagerId', 'reportingDirectorId']) {
    const r = await patch(ACTORS.admin, E.member2, { [field]: E.member2 });
    assert.equal(r.status, 400, field);
    assert.equal(r.body.error, REPORTING_ERRORS.self);
    assert.ok(untouched(r.fake));
  }
});

test('8.1j reporting: direct and indirect cycles through either edge are refused (409)', async () => {
  // Direct: mgr reports to member? member already reports to mgr (manager edge) -> cycle.
  const direct = await patch(ACTORS.admin, E.mgr, { reportingManagerId: E.member });
  assert.equal(direct.status, 409);
  assert.equal(direct.body.error, REPORTING_ERRORS.cycle);
  assert.ok(untouched(direct.fake));
  // Indirect through the director edge: member -> mgr -(director)-> dir; making dir report to member closes it.
  const indirect = await patch(ACTORS.admin, E.dir, { reportingManagerId: E.member });
  assert.equal(indirect.status, 409);
  assert.equal(indirect.body.error, REPORTING_ERRORS.cycle);
  // Mixed edges: dir's director becomes member2 is fine (member2 has no chain); then member2 -> dir would cycle.
  const fake = createFakeDb();
  assert.equal((await patch(ACTORS.admin, E.dir, { reportingDirectorId: E.member2 }, fake)).status, 200);
  const closing = await patch(ACTORS.admin, E.member2, { reportingManagerId: E.mgr }, fake);
  assert.equal(closing.status, 409, 'member2 -> mgr -> dir -> member2');
  assert.equal(person(fake, E.member2).reportingManagerId, null);
});

test(`8.1j reporting: the ancestor walk stops at ${REPORTING_MAX_DEPTH} levels; a pre-existing cycle above is refused, not repaired`, async () => {
  const build = (levels: number) => {
    const fake = createFakeDb();
    const ids = Array.from({ length: levels }, () => randomUUID());
    ids.forEach((id, i) => {
      fake.state.employees.push(emp(id, `Chain${i}`, { reportingManagerId: ids[i + 1] ?? null }));
      fake.state.roles.set(id, new Set(['MANAGER']));
    });
    return { fake, top: ids[0] };
  };
  const ok = build(REPORTING_MAX_DEPTH);
  assert.equal((await patch(ACTORS.admin, E.plain, { reportingManagerId: ok.top }, ok.fake)).status, 200, `${REPORTING_MAX_DEPTH} levels allowed`);
  const deep = build(REPORTING_MAX_DEPTH + 1);
  const r = await patch(ACTORS.admin, E.plain, { reportingManagerId: deep.top }, deep.fake);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, REPORTING_ERRORS.tooDeep);
  assert.ok(untouched(deep.fake));
  assert.ok(deep.fake.log.raw.filter((t) => t === 'reporting:ancestor-lock').length <= REPORTING_MAX_DEPTH);

  const loop = createFakeDb();
  person(loop, E.mgr2).reportingManagerId = E.dirMgr;
  person(loop, E.dirMgr).reportingManagerId = E.mgr2; // corrupt data, not involving the target
  const looped = await patch(ACTORS.admin, E.plain, { reportingManagerId: E.mgr2 }, loop);
  assert.equal(looped.status, 409);
  assert.equal(person(loop, E.dirMgr).reportingManagerId, E.mgr2, 'pre-existing data untouched');
});

// ========================= changes, clearing, audit =========================

test('8.1j reporting: clearing either line with null; omitted lines preserved; no-op writes and audits nothing', async () => {
  const clearM = await patch(ACTORS.admin, E.member, { reportingManagerId: null });
  assert.equal(clearM.status, 200);
  assert.equal(person(clearM.fake, E.member).reportingManagerId, null);
  assert.equal(person(clearM.fake, E.member).reportingDirectorId, E.dir);
  const clearD = await patch(ACTORS.admin, E.member, { reportingDirectorId: null });
  assert.equal(person(clearD.fake, E.member).reportingDirectorId, null);
  assert.equal(person(clearD.fake, E.member).reportingManagerId, E.mgr);
  // Clearing never needs the cycle walk or role checks.
  assert.deepEqual(clearD.fake.log.raw, ['reporting:target-lock']);
  const same = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr, reportingDirectorId: E.dir });
  assert.equal(same.status, 200);
  assert.ok(untouched(same.fake));
});

test('8.1j reporting: one audit row with only the changed lines (before/after) and the verified actor; safe response', async () => {
  const r = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr2, reportingDirectorId: E.dir });
  assert.equal(r.status, 200);
  assert.equal(r.fake.state.audits.length, 1);
  const a = r.fake.state.audits[0];
  assert.equal(a.action, 'EMPLOYEE_REPORTING_UPDATE');
  assert.equal(a.entity, 'Employee');
  assert.equal(a.entityId, E.member);
  assert.equal(a.userId, ACTORS.admin.actor.id);
  assert.deepEqual(JSON.parse(a.details), { fields: ['reportingManagerId'], before: { reportingManagerId: E.mgr }, after: { reportingManagerId: E.mgr2 } });
  assert.deepEqual(r.fake.log.updates, [{ reportingManagerId: E.mgr2 }], 'only the changed line is written');
  // The existing detail allowlist (email only where the existing canSeeEmail rule allows it).
  const allow = ['avatarUrl', 'department', 'designation', 'email', 'employeeId', 'id', 'joiningDate', 'name', 'reportingManager', 'role', 'status'];
  for (const key of Object.keys(r.body)) assert.ok(allow.includes(key), key);
  assert.equal('reportingDirectorId' in r.body || 'phone' in r.body, false);
  assert.equal(JSON.stringify(r.body).includes('authUserId'), false);
});

test('8.1j reporting: audit failure and a concurrency abort roll the change back (503 / 409)', async () => {
  const failing = createFakeDb();
  failing.hooks.failAudit = true;
  const r = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr2 }, failing);
  assert.equal(r.status, 503);
  assert.equal(person(failing, E.member).reportingManagerId, E.mgr);
  assert.equal(failing.state.audits.length, 0);
  const aborting = createFakeDb();
  aborting.hooks.abort = true;
  const c = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr2 }, aborting);
  assert.equal(c.status, 409);
  assert.equal(person(aborting, E.member).reportingManagerId, E.mgr);
});

// ========================= concurrency (lock model) =========================

test('8.1j reporting: two concurrent changes that would together form a cycle: exactly one succeeds, never a cycle', async () => {
  // A: mgr2.manager = dirMgr;  B: dirMgr.manager = mgr2. Each is valid alone; together they form a cycle.
  for (let i = 0; i < 5; i++) {
    const fake = createFakeDb();
    const [a, b] = await Promise.all([
      patch(ACTORS.admin, E.mgr2, { reportingManagerId: E.dirMgr }, fake),
      patch(ACTORS.founder, E.dirMgr, { reportingManagerId: E.mgr2 }, fake),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409], `run ${i}`);
    const m = person(fake, E.mgr2).reportingManagerId;
    const d = person(fake, E.dirMgr).reportingManagerId;
    assert.ok(!(m === E.dirMgr && d === E.mgr2), 'no cycle committed');
    assert.equal(fake.state.audits.length, 1);
  }
});

test('8.1j reporting: when the first change commits before the second starts, the second sees it and is refused (409 cycle)', async () => {
  const fake = createFakeDb();
  assert.equal((await patch(ACTORS.admin, E.mgr2, { reportingManagerId: E.dirMgr }, fake)).status, 200);
  const second = await patch(ACTORS.admin, E.dirMgr, { reportingManagerId: E.mgr2 }, fake);
  assert.equal(second.status, 409);
  assert.equal(second.body.error, REPORTING_ERRORS.cycle);
});

test('8.1j reporting: the lock order is target (FOR UPDATE), candidates, role rows, then ancestors level by level', async () => {
  const r = await patch(ACTORS.admin, E.member, { reportingManagerId: E.mgr2, reportingDirectorId: E.dirMgr });
  assert.equal(r.status, 200);
  assert.deepEqual(r.fake.log.raw, [
    'reporting:target-lock', 'reporting:candidate-lock', 'reporting:role-lock', 'reporting:role-lock',
    'reporting:ancestor-lock', 'reporting:ancestor-lock',
  ]);
});
