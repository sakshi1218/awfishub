// Real-PostgreSQL integration and concurrency tests for Milestones 8.1f-8.1j: reporting-line management, employee transfer,
// deactivation, reactivation, profile update, and the department mutations they interact with.
// Opt-in only: skipped unless AWFISHUB_PG_TEST_URL and AWFISHUB_PG_TEST_APP_URL are set; the harness refuses any target other
// than localhost:5432/awfishub_migration_check and verifies each session before use.
//
// Mutations run as the RUNTIME login (awfishub_t_app, member of awfishub_app), so its real privileges, RLS policies and
// triggers apply (FOR SHARE / FOR UPDATE need UPDATE privilege). The actor's RBAC data is loaded from the database by
// authz-data (real catalogue, real hierarchy.manage rows). Fixtures are created by the owner login and COMMITTED: every
// employee has an RBT-EM-<run>-* employeeId and every department an RBT_EM_* code, and each is recorded in a run-scoped
// PgFixtureLedger (8.1l). Employees and AuditLog rows can never be deleted (H3); after() revokes every role, grant and live
// link token of exactly the recorded employees, deactivates and unlinks them, and deletes exactly the recorded departments.
// Concurrency tests release every latch and await every operation in finally blocks, so no transaction is still holding
// locks when cleanup runs.
// Run this file on its own (not in parallel with the other .pg suites).
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { loadActorData } from './authz-data';
import { authorizePermission, loadActorContext, type ActorContext } from './authz-core';
import {
  deactivateEmployee,
  handleUpdateEmployeeProfile,
  reactivateEmployee,
  targetCheck,
  transferEmployee,
  updateEmployeeProfile,
  type EmployeeDb,
  type EmployeeTx,
} from './employee-mutations';
import { handleUpdateReportingLine, REPORTING_ERRORS, updateReportingLine } from './reporting-mutations';
import { setDepartmentHead, setDepartmentStatus, updateDepartmentMetadata, type DepartmentDb } from './department-mutations';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
let app: PrismaClient;
const ledger = new PgFixtureLedger('employee-mutations');
let founder = '';

const ORIGIN = 'http://localhost:3000';
const PREFIX = 'RBT-EM-';
const tag = () => randomUUID().slice(0, 8);


// ---------- fixtures (owner login, committed) ----------

async function mkEmp(opts: { status?: string; manager?: string | null; director?: string | null; dept?: string | null; legacyRole?: string } = {}) {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  ledger.trackEmployee(id);
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt",
                                   "reportingManagerId", "reportingDirectorId", "departmentId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', $5, 'ACTIVE', false, now(), $6::uuid, $7::uuid, $8::uuid, now())`,
    id, code, `EM Test ${t}`, `rbt-em-${t}@example.test`, opts.legacyRole ?? 'EMPLOYEE', opts.manager ?? null, opts.director ?? null, opts.dept ?? null,
  );
  if (opts.status && opts.status !== 'ACTIVE') await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = $2 WHERE "id" = $1::uuid`, id, opts.status);
  return id;
}

async function mkDept(isActive = true) {
  const id = ledger.trackDepartment(randomUUID()); // registered before the INSERT
  const t = tag().toUpperCase();
  await owner.$executeRawUnsafe(`INSERT INTO public."Department" ("id", "name", "code", "isActive", "updatedAt") VALUES ($1::uuid, $2, $3, $4, now())`,
    id, `RBT EM Dept ${t}`, `RBT_EM_${t}`, isActive);
  return id;
}

/** Non-protected role, assigned by this suite's RBAC Founder (holds rbac.roles.assign at ORG). Returns the assignment id. */
async function assign(employeeId: string, role: string) {
  const id = randomUUID();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'employee-mutations pg test', now() - interval '1 second' FROM public."Role" r WHERE r."code" = $4`,
    id, employeeId, founder, role);
  return id;
}
const revokeSql = `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'employee-mutations pg test' WHERE "id" = $1::uuid`;

async function grantElevated(employeeId: string) {
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeBundleGrant" ("id", "employeeId", "bundleId", "grantedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, b."id", $3::uuid, 'employee-mutations pg test ELEVATED_DIRECTOR', now() - interval '1 second'
     FROM public."PermissionBundle" b WHERE b."code" = 'ELEVATED_DIRECTOR'`, randomUUID(), employeeId, founder);
}

const row = async (id: string) =>
  (await owner.$queryRawUnsafe<{ status: string; departmentId: string | null; reportingManagerId: string | null; reportingDirectorId: string | null; name: string }[]>(
    `SELECT "status", "departmentId"::text AS "departmentId", "reportingManagerId"::text AS "reportingManagerId",
            "reportingDirectorId"::text AS "reportingDirectorId", "name" FROM public."Employee" WHERE "id" = $1::uuid`, id))[0];
const deptRow = async (id: string) =>
  (await owner.$queryRawUnsafe<{ isActive: boolean; headOfDepartmentId: string | null; name: string }[]>(
    `SELECT "isActive", "headOfDepartmentId"::text AS "headOfDepartmentId", "name" FROM public."Department" WHERE "id" = $1::uuid`, id))[0];
const audits = (entityId: string) =>
  owner.$queryRawUnsafe<{ action: string; userId: string; details: string }[]>(
    `SELECT "action", "userId"::text AS "userId", "details" FROM public."AuditLog" WHERE "entityId" = $1 ORDER BY "createdAt", "id"`, entityId);

// ---------- actors (real RBAC data through the runtime login) ----------

const authorizer = (actorId: string, permission: string) => () =>
  authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: actorId } }), loadActorData: (id) => loadActorData(app, id) }, permission);
async function ctxOf(actorId: string): Promise<ActorContext> {
  const r = loadActorContext(actorId, await loadActorData(app, actorId));
  assert.ok(r.ok);
  return r.ctx;
}

// ---------- the runtime login as the module's database, with optional gates ----------

type Gate = { tag: string; wait: () => Promise<void> };
function appDb(opts: { gate?: Gate; failAudit?: boolean } = {}): EmployeeDb & DepartmentDb {
  return {
    $transaction: (fn: (tx: EmployeeTx) => Promise<unknown>, options?: object) =>
      app.$transaction(async (tx) => {
        let fired = false;
        const view = {
          employee: tx.employee,
          department: tx.department,
          auditLog: opts.failAudit ? { create: async () => { throw new Error('audit insert failed'); } } : tx.auditLog,
          $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
            if (opts.gate && !fired && strings.join('?').includes(`/* ${opts.gate.tag} */`)) {
              fired = true;
              await opts.gate.wait();
            }
            return tx.$queryRaw(strings, ...values);
          },
        };
        return fn(view as unknown as EmployeeTx);
      }, { timeout: 30_000, maxWait: 10_000, ...(options ?? {}) }),
  } as unknown as EmployeeDb & DepartmentDb;
}

function barrier(parties: number, timeoutMs = 8000) {
  let arrived = 0;
  let release!: () => void;
  const open = new Promise<void>((r) => (release = r));
  return async () => {
    arrived++;
    if (arrived >= parties) release();
    await Promise.race([open, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('barrier timeout')), timeoutMs))]);
  };
}
// 8.1l: every latch and every in-flight operation is registered; afterEach releases all latches and waits for every
// operation to settle (pass or fail), so no transaction still holds locks or uses fixtures when the next test or cleanup runs.
const openLatches = new Set<() => void>();
const inFlight = new Set<Promise<unknown>>();
// Follow-up (8.1l review, B): this waits without a timeout. A transaction that never settles would hang the suite rather
// than fail it; it is not raced against cleanup, so no active transaction is left behind either way.
afterEach(async () => {
  for (const open of Array.from(openLatches)) open();
  openLatches.clear();
  await Promise.allSettled(Array.from(inFlight));
  inFlight.clear();
});
const latch = () => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); openLatches.add(open); return { wait: () => p, open }; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tracked = <T>(p: Promise<T>) => {
  const s = { done: false, value: undefined as T | undefined };
  const q = p.then((v) => { s.done = true; s.value = v; return v; }, (e: unknown) => { s.done = true; throw e; });
  inFlight.add(q.catch(() => undefined));
  return Object.assign(s, { promise: q });
};

const reportingReq = (id: string, body: unknown) => new Request(`${ORIGIN}/api/employees/${id}/reporting`, {
  method: 'PATCH', body: JSON.stringify(body), headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
});
async function reporting(actorId: string, id: string, body: unknown, db: EmployeeDb = appDb()) {
  const res = await handleUpdateReportingLine(reportingReq(id, body), id, { authorize: authorizer(actorId, 'hierarchy.manage'), update: (c) => updateReportingLine(db, c) });
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
}

// ---------- lifecycle ----------

let admin = '';
let hr = '';
let director = '';
let elevated = '';

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  await requirePgBaseline(owner, 'employee-mutations', ['original-11', 'phase-9.1', 'wave-a', 'wave-a-fix1', 'wave-a-fix1-history', 'admin-delegation-policy']);
  app = await connectPgTest('app', targets.app!);
  founder = await mkEmp();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'employee-mutations pg test Founder (system procedure)', now() - interval '1 second'
     FROM public."Role" r WHERE r."code" = 'FOUNDER'`, randomUUID(), founder);
  admin = await mkEmp(); await ownerAssignRole(owner, admin, 'ADMIN', founder, 'employee-mutations pg test'); // Wave A: owner-run procedure
  hr = await mkEmp(); await assign(hr, 'HR');
  director = await mkEmp(); await assign(director, 'DIRECTOR');
  elevated = await mkEmp(); await assign(elevated, 'DIRECTOR'); await grantElevated(elevated);
});

after(async () => {
  if (skip || !owner) return;
  try {
    const report = await ledger.cleanup(owner);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await app?.$disconnect();
    await owner.$disconnect();
  }
});

// ========================= reporting lines (8.1j) =========================

test('8.1j pg: ADMIN (role), ELEVATED_DIRECTOR (bundle) and the Founder change a line as the runtime login; HR and DIRECTOR are refused', { skip }, async () => {
  const mgr = await mkEmp(); await assign(mgr, 'MANAGER');
  for (const actor of [admin, elevated, founder]) {
    const member = await mkEmp();
    const r = await reporting(actor, member, { reportingManagerId: mgr });
    assert.equal(r.status, 200);
    assert.equal(r.cache, 'no-store');
    assert.equal((await row(member)).reportingManagerId, mgr);
    const a = await audits(member);
    assert.equal(a.length, 1);
    assert.equal(a[0].action, 'EMPLOYEE_REPORTING_UPDATE');
    assert.equal(a[0].userId, actor);
    assert.deepEqual(JSON.parse(a[0].details), { fields: ['reportingManagerId'], before: { reportingManagerId: null }, after: { reportingManagerId: mgr } });
  }
  for (const actor of [hr, director]) {
    const member = await mkEmp();
    const r = await reporting(actor, member, { reportingManagerId: mgr });
    assert.equal(r.status, 403);
    assert.equal((await row(member)).reportingManagerId, null);
    assert.equal((await audits(member)).length, 0);
  }
});

test('8.1j pg: candidate validation on real rows: missing 404, INACTIVE 409, no / revoked / wrong / legacy-only role 409, self 400', { skip }, async () => {
  const member = await mkEmp();
  const gone = await mkEmp({ status: 'INACTIVE' });
  const onLeave = await mkEmp({ status: 'ON_LEAVE' });
  const plain = await mkEmp();
  const legacy = await mkEmp({ legacyRole: 'MANAGER' });
  const mgrOnly = await mkEmp(); await assign(mgrOnly, 'MANAGER');
  const revoked = await mkEmp(); const asg = await assign(revoked, 'MANAGER'); await owner.$executeRawUnsafe(revokeSql, asg, founder);
  const cases: [Record<string, string>, number, string][] = [
    [{ reportingManagerId: randomUUID() }, 404, REPORTING_ERRORS.reportingNotFound],
    [{ reportingManagerId: gone }, 409, REPORTING_ERRORS.reportingInactive],
    [{ reportingDirectorId: onLeave }, 409, REPORTING_ERRORS.reportingInactive],
    [{ reportingManagerId: plain }, 409, REPORTING_ERRORS.reportingRole],
    [{ reportingManagerId: legacy }, 409, REPORTING_ERRORS.reportingRole],
    [{ reportingManagerId: revoked }, 409, REPORTING_ERRORS.reportingRole],
    [{ reportingDirectorId: mgrOnly }, 409, REPORTING_ERRORS.reportingRole],
    [{ reportingManagerId: member }, 400, REPORTING_ERRORS.self],
  ];
  for (const [body, status, error] of cases) {
    const r = await reporting(admin, member, body);
    assert.equal(r.status, status, JSON.stringify(body));
    assert.equal(r.body.error, error);
  }
  assert.equal((await audits(member)).length, 0);
  const missing = await reporting(admin, randomUUID(), { reportingManagerId: mgrOnly });
  assert.equal(missing.status, 404);
});

test('8.1j pg: direct and indirect (mixed-edge) cycles refused; clearing and omitted lines; inactive target allowed', { skip }, async () => {
  const dir = await mkEmp(); await assign(dir, 'DIRECTOR');
  const mgr = await mkEmp({ director: dir }); await assign(mgr, 'MANAGER');
  const member = await mkEmp({ manager: mgr, director: dir });
  await assign(member, 'MANAGER');
  // Direct: mgr -> member while member -> mgr.
  assert.equal((await reporting(admin, mgr, { reportingManagerId: member })).body.error, REPORTING_ERRORS.cycle);
  // Indirect through the director edge: dir -> member -> mgr -(director)-> dir.
  assert.equal((await reporting(admin, dir, { reportingManagerId: member })).body.error, REPORTING_ERRORS.cycle);
  assert.equal((await row(dir)).reportingManagerId, null);
  // Clearing one line keeps the other; then the omitted line is preserved.
  assert.equal((await reporting(admin, member, { reportingManagerId: null })).status, 200);
  assert.deepEqual([(await row(member)).reportingManagerId, (await row(member)).reportingDirectorId], [null, dir]);
  assert.equal((await reporting(admin, member, { reportingDirectorId: null })).status, 200);
  assert.deepEqual([(await row(member)).reportingManagerId, (await row(member)).reportingDirectorId], [null, null]);
  // Approved: the target may be INACTIVE or ON_LEAVE.
  for (const status of ['INACTIVE', 'ON_LEAVE']) {
    const t = await mkEmp({ status });
    assert.equal((await reporting(admin, t, { reportingManagerId: mgr })).status, 200, status);
  }
  // Approved: an authorized actor may change their own reporting line.
  assert.equal((await reporting(admin, admin, { reportingManagerId: mgr })).status, 200);
});

test('8.1j pg: the ancestor walk allows 32 levels, refuses 33 and a pre-existing cycle above (data not repaired)', { skip }, async () => {
  const chain = async (levels: number) => {
    let above: string | null = null;
    let top = '';
    for (let i = 0; i < levels; i++) { top = await mkEmp({ manager: above }); above = top; }
    await assign(top, 'MANAGER');
    return top; // the lowest employee (level 1), whose chain has `levels` levels including itself
  };
  const ok = await chain(32);
  assert.equal((await reporting(admin, await mkEmp(), { reportingManagerId: ok })).status, 200);
  const deep = await chain(33);
  const target = await mkEmp();
  const r = await reporting(admin, target, { reportingManagerId: deep });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, REPORTING_ERRORS.tooDeep);
  assert.equal((await row(target)).reportingManagerId, null);
  // Corrupt pre-existing data not involving the target: a <-> b. Refused, and left as it is.
  const a = await mkEmp(); const b = await mkEmp({ manager: a });
  await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "reportingManagerId" = $2::uuid WHERE "id" = $1::uuid`, a, b);
  await assign(a, 'MANAGER');
  const looped = await reporting(admin, await mkEmp(), { reportingManagerId: a });
  assert.equal(looped.status, 409);
  assert.equal((await row(a)).reportingManagerId, b);
});

test('8.1j pg: a failing audit insert rolls the whole change back (503, nothing committed)', { skip }, async () => {
  const mgr = await mkEmp(); await assign(mgr, 'MANAGER');
  const member = await mkEmp();
  const r = await reporting(admin, member, { reportingManagerId: mgr }, appDb({ failAudit: true }));
  assert.equal(r.status, 503);
  assert.equal((await row(member)).reportingManagerId, null);
  assert.equal((await audits(member)).length, 0);
});

test('8.1j pg concurrency: two requests that together would form a cycle deadlock in PostgreSQL; one aborts (40P01 -> 409), never a cycle', { skip }, async () => {
  const outcomes: string[] = [];
  for (let i = 0; i < 3; i++) {
    const x = await mkEmp(); await assign(x, 'MANAGER');
    const y = await mkEmp(); await assign(y, 'MANAGER');
    const meet = barrier(2);
    // Both hold their own target row FOR UPDATE, then each asks for the other's row FOR SHARE.
    const [a, b] = await Promise.all([
      tracked(reporting(admin, x, { reportingManagerId: y }, appDb({ gate: { tag: 'reporting:candidate-lock', wait: meet } }))).promise,
      tracked(reporting(founder, y, { reportingManagerId: x }, appDb({ gate: { tag: 'reporting:candidate-lock', wait: meet } }))).promise,
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409], `run ${i}`);
    const loser = a.status === 409 ? a : b;
    outcomes.push(loser.body.error === REPORTING_ERRORS.conflict ? 'deadlock-409' : loser.body.error === REPORTING_ERRORS.cycle ? 'cycle-409' : loser.body.error);
    const [rx, ry] = [await row(x), await row(y)];
    assert.ok(!(rx.reportingManagerId === y && ry.reportingManagerId === x), 'no cycle committed');
    assert.equal((await audits(x)).length + (await audits(y)).length, 1, 'exactly one audited change');
  }
  console.log('# cycle race outcomes:', outcomes.join(', '));
  assert.ok(outcomes.every((o) => o === 'deadlock-409' || o === 'cycle-409'));
});

test('8.1j pg concurrency: a role revocation committed while the request waits is seen (409); one in flight waits for the request', { skip }, async () => {
  // (1) Revocation first: it holds the EmployeeRole row; the request's FOR SHARE OF er waits, then sees it revoked.
  const y = await mkEmp(); const asg = await assign(y, 'MANAGER');
  const x = await mkEmp();
  const hold = latch();
  const revoking = tracked(owner.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(revokeSql, asg, founder);
    await hold.wait();
  }, { timeout: 30_000 }));
  await sleep(300);
  const req = tracked(reporting(admin, x, { reportingManagerId: y }));
  await sleep(1500);
  assert.equal(req.done, false, 'the request waits on the locked role row');
  hold.open();
  await revoking.promise;
  const r = await req.promise;
  assert.equal(r.status, 409);
  assert.equal(r.body.error, REPORTING_ERRORS.reportingRole);
  assert.equal((await row(x)).reportingManagerId, null);

  // (2) Request first: it holds the role row FOR SHARE until commit; the revocation must wait for it.
  const y2 = await mkEmp(); const asg2 = await assign(y2, 'MANAGER');
  const x2 = await mkEmp();
  const paused = latch();
  const reached = latch();
  const req2 = tracked(reporting(admin, x2, { reportingManagerId: y2 }, appDb({ gate: { tag: 'reporting:ancestor-lock', wait: async () => { reached.open(); await paused.wait(); } } })));
  await reached.wait();
  const revoke2 = tracked(owner.$executeRawUnsafe(revokeSql, asg2, founder));
  await sleep(1500);
  assert.equal(revoke2.done, false, 'the revocation waits for the reporting transaction');
  paused.open();
  assert.equal((await req2.promise).status, 200);
  await revoke2.promise;
  assert.equal((await row(x2)).reportingManagerId, y2);
});

test('8.1j pg concurrency: a deactivation committed while the request waits on the candidate row is seen (409 inactive)', { skip }, async () => {
  const y = await mkEmp(); const asg = await assign(y, 'MANAGER');
  const x = await mkEmp();
  const hold = latch();
  const deactivating = tracked(owner.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(revokeSql, asg, founder); // the database guard requires no active role
    await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, y);
    await hold.wait();
  }, { timeout: 30_000 }));
  await sleep(300);
  const req = tracked(reporting(admin, x, { reportingManagerId: y }));
  await sleep(1500);
  assert.equal(req.done, false, 'the request waits on the candidate row (FOR SHARE vs the uncommitted UPDATE)');
  hold.open();
  await deactivating.promise;
  const r = await req.promise;
  assert.equal(r.status, 409);
  assert.equal(r.body.error, REPORTING_ERRORS.reportingInactive);
});

// ========================= employee mutations (8.1g/h/i) =========================

test('8.1g/h pg: transfer clears the source head assignment; deactivation refuses active access, then clears heads; reactivation', { skip }, async () => {
  const d1 = await mkDept();
  const d2 = await mkDept();
  const e = await mkEmp({ dept: d1 });
  const ctx = await ctxOf(founder);
  const head = await setDepartmentHead(appDb(), { departmentId: d1, headId: e, canView: () => true, actorId: founder, ipAddress: null });
  assert.ok(head.ok);
  const t = await transferEmployee(appDb(), { employeeId: e, destinationId: d2, reason: 'Approved department change', check: targetCheck(ctx, 'transfer'), actorId: founder, ipAddress: null });
  assert.ok(t.ok && t.changed);
  assert.equal((await row(e)).departmentId, d2);
  assert.equal((await deptRow(d1)).headOfDepartmentId, null);
  assert.deepEqual((await audits(e)).map((a) => a.action), ['EMPLOYEE_TRANSFER']);
  assert.deepEqual((await audits(d1)).map((a) => a.action), ['DEPARTMENT_HEAD_ASSIGN', 'DEPARTMENT_HEAD_CLEAR']);

  // Deactivation: refused while a role is active (pre-check), then succeeds and clears the head of d2.
  await setDepartmentHead(appDb(), { departmentId: d2, headId: e, canView: () => true, actorId: founder, ipAddress: null });
  const asg = await assign(e, 'MANAGER');
  const refused = await deactivateEmployee(appDb(), { employeeId: e, reason: 'Approved separation', check: targetCheck(ctx, 'deactivate'), actorId: founder, ipAddress: null });
  assert.deepEqual(refused, { ok: false, code: 'HAS_ACTIVE_ACCESS' });
  await owner.$executeRawUnsafe(revokeSql, asg, founder);
  const off = await deactivateEmployee(appDb(), { employeeId: e, reason: 'Approved separation', check: targetCheck(ctx, 'deactivate'), actorId: founder, ipAddress: null });
  assert.ok(off.ok && off.changed);
  assert.equal((await row(e)).status, 'INACTIVE');
  assert.equal((await deptRow(d2)).headOfDepartmentId, null);

  // Reactivation into an inactive department is refused; into an active one it succeeds.
  await owner.$executeRawUnsafe(`UPDATE public."Department" SET "isActive" = false WHERE "id" = $1::uuid`, d2);
  assert.deepEqual(await reactivateEmployee(appDb(), { employeeId: e, reason: 'Approved return', check: targetCheck(ctx, 'reactivate'), actorId: founder, ipAddress: null }), { ok: false, code: 'DEPARTMENT_INACTIVE' });
  await owner.$executeRawUnsafe(`UPDATE public."Department" SET "isActive" = true WHERE "id" = $1::uuid`, d2);
  const on = await reactivateEmployee(appDb(), { employeeId: e, reason: 'Approved return', check: targetCheck(ctx, 'reactivate'), actorId: founder, ipAddress: null });
  assert.ok(on.ok && on.changed);
  assert.deepEqual((await audits(e)).map((a) => a.action), ['EMPLOYEE_TRANSFER', 'EMPLOYEE_DEACTIVATE', 'EMPLOYEE_REACTIVATE']);
});

test('8.1h pg: the database guard (rbac_employee_guard) refuses INACTIVE while a role is active, even past the pre-check', { skip }, async () => {
  const e = await mkEmp();
  await assign(e, 'MANAGER');
  // Bypass the application pre-check: the app login itself tries the UPDATE.
  await assert.rejects(app.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, e), /revoke every active role/);
  assert.equal((await row(e)).status, 'ACTIVE');
});

test('8.1g pg: a failing audit insert rolls back the transfer AND its head clearing', { skip }, async () => {
  const d1 = await mkDept();
  const d2 = await mkDept();
  const e = await mkEmp({ dept: d1 });
  await setDepartmentHead(appDb(), { departmentId: d1, headId: e, canView: () => true, actorId: founder, ipAddress: null });
  const ctx = await ctxOf(founder);
  await assert.rejects(transferEmployee(appDb({ failAudit: true }), { employeeId: e, destinationId: d2, reason: 'Approved department change', check: targetCheck(ctx, 'transfer'), actorId: founder, ipAddress: null }));
  assert.equal((await row(e)).departmentId, d1);
  assert.equal((await deptRow(d1)).headOfDepartmentId, e);
  assert.deepEqual((await audits(e)).map((a) => a.action), []);
});

test('8.1g pg concurrency: a head assignment committed between the transfer pre-read and its locks makes the transfer abort (409 CONFLICT)', { skip }, async () => {
  const d1 = await mkDept();
  const d2 = await mkDept();
  const e = await mkEmp({ dept: d1 });
  const ctx = await ctxOf(founder);
  const paused = latch();
  const reached = latch();
  const transfer = tracked(transferEmployee(appDb({ gate: { tag: 'department:lock', wait: async () => { reached.open(); await paused.wait(); } } }),
    { employeeId: e, destinationId: d2, reason: 'Approved department change', check: targetCheck(ctx, 'transfer'), actorId: founder, ipAddress: null })).promise;
  await reached.wait();
  assert.ok((await setDepartmentHead(appDb(), { departmentId: d1, headId: e, canView: () => true, actorId: founder, ipAddress: null })).ok);
  paused.open();
  assert.deepEqual(await transfer, { ok: false, code: 'CONFLICT' });
  // Invariant: a head is a member of the department it heads.
  assert.equal((await row(e)).departmentId, d1);
  assert.equal((await deptRow(d1)).headOfDepartmentId, e);
});

test('8.1f/8.1h pg concurrency: department deactivation racing an employee reactivation never leaves an ACTIVE member in an inactive department', { skip }, async () => {
  const d = await mkDept();
  const e = await mkEmp({ dept: d, status: 'INACTIVE' });
  const ctx = await ctxOf(founder);
  const paused = latch();
  const reached = latch();
  // Reactivation locks the department row FOR UPDATE, then pauses before locking the employee.
  const reactivation = tracked(reactivateEmployee(appDb({ gate: { tag: 'employee:lock', wait: async () => { reached.open(); await paused.wait(); } } }),
    { employeeId: e, reason: 'Approved return', check: targetCheck(ctx, 'reactivate'), actorId: founder, ipAddress: null })).promise;
  await reached.wait();
  const deactivation = tracked(setDepartmentStatus(appDb(), { departmentId: d, isActive: false, actorId: founder, ipAddress: null }).then(
    (v) => ({ kind: 'result' as const, v }), (err: unknown) => ({ kind: 'error' as const, code: (err as { code?: string; meta?: { code?: string } }).meta?.code ?? (err as { code?: string }).code })));
  await sleep(1500);
  assert.equal(deactivation.done, false, 'the department status change waits for the department row');
  paused.open();
  assert.ok((await reactivation).ok);
  const d2 = await deactivation.promise;
  console.log('# department deactivation after reactivation:', JSON.stringify(d2.kind === 'result' ? d2.v.ok ? 'deactivated' : d2.v.code : `error ${d2.code}`));
  const [emp, dep] = [await row(e), await deptRow(d)];
  assert.ok(!(emp.status === 'ACTIVE' && dep.isActive === false), 'no ACTIVE employee in an inactive department');
});

test('8.1f/8.1h pg concurrency: a department deactivation in flight makes a reactivation wait, then refuse (DEPARTMENT_INACTIVE)', { skip }, async () => {
  const d = await mkDept();
  const e = await mkEmp({ dept: d, status: 'INACTIVE' });
  const ctx = await ctxOf(founder);
  const hold = latch();
  const deactivating = tracked(owner.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM public."Department" WHERE "id" = $1::uuid FOR UPDATE`, d);
    await tx.$executeRawUnsafe(`UPDATE public."Department" SET "isActive" = false WHERE "id" = $1::uuid`, d);
    await hold.wait();
  }, { timeout: 30_000 }));
  await sleep(300);
  const reactivation = tracked(reactivateEmployee(appDb(), { employeeId: e, reason: 'Approved return', check: targetCheck(ctx, 'reactivate'), actorId: founder, ipAddress: null }));
  await sleep(1500);
  assert.equal(reactivation.done, false, 'the reactivation waits for the department row');
  hold.open();
  await deactivating.promise;
  assert.deepEqual(await reactivation.promise, { ok: false, code: 'DEPARTMENT_INACTIVE' });
  assert.equal((await row(e)).status, 'INACTIVE');
});

test('8.1i pg: profile update as the runtime login writes only changed fields and one audit row', { skip }, async () => {
  const e = await mkEmp();
  const req = new Request(`${ORIGIN}/api/employees/${e}`, { method: 'PATCH', body: JSON.stringify({ name: 'RBT EM Renamed', phone: '+91 98765 43210' }),
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } });
  const res = await handleUpdateEmployeeProfile(req, e, { authorize: authorizer(admin, 'employees.manage'), update: (c) => updateEmployeeProfile(appDb(), c) });
  assert.equal(res.status, 200);
  assert.equal((await row(e)).name, 'RBT EM Renamed');
  const a = await audits(e);
  assert.equal(a.length, 1);
  assert.equal(a[0].action, 'EMPLOYEE_PROFILE_UPDATE');
  assert.deepEqual(JSON.parse(a[0].details).fields, ['name', 'phone']);
});

test('8.1f pg: department metadata update, membership-checked head assignment and active-member protection', { skip }, async () => {
  const d = await mkDept();
  const member = await mkEmp({ dept: d });
  const outsider = await mkEmp();
  const meta = await updateDepartmentMetadata(appDb(), { departmentId: d, changes: { description: 'RBT EM description' }, actorId: founder, ipAddress: null });
  assert.ok(meta.ok && meta.changed);
  assert.deepEqual(await setDepartmentHead(appDb(), { departmentId: d, headId: outsider, canView: () => true, actorId: founder, ipAddress: null }), { ok: false, code: 'INELIGIBLE' });
  assert.ok((await setDepartmentHead(appDb(), { departmentId: d, headId: member, canView: () => true, actorId: founder, ipAddress: null })).ok);
  assert.deepEqual(await setDepartmentStatus(appDb(), { departmentId: d, isActive: false, actorId: founder, ipAddress: null }), { ok: false, code: 'HAS_ACTIVE_MEMBERS' });
  assert.deepEqual((await audits(d)).map((x) => x.action), ['DEPARTMENT_UPDATE', 'DEPARTMENT_HEAD_ASSIGN']);
});
