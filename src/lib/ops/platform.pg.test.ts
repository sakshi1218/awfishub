// Phase 9.2/9.3 real-PostgreSQL tests, run as the RUNTIME login (awfishub_t_app): notifications, operational reports,
// RBAC administration and the Sales/Colleges CRM against real privileges, RLS, RBAC triggers and the real schema (so
// every Prisma query shape — relation filters, groupBy, case-insensitive search — is executed for real).
// Opt-in and pinned by the harness (localhost:5432/awfishub_migration_check). Fixtures: RBT-PL-<run>-* employees in a
// run-scoped PgFixtureLedger (roles revoked, employees deactivated in after()). Business rows of fixtures remain, as every
// audit/history row does. Needs no Phase 9.1 migration. Run on its own (not in parallel with the other .pg suites).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets } from '../pg-test-harness';
import { loadActorData } from '../authz-data';
import { loadActorContext, type ActorContext } from '../authz-core';
import { OpsError, type OpsDb } from './core';
import { notify, handleListNotifications, handleMarkRead } from './notifications';
import { handleReport } from './reports';
import { assignRole, revokeRole, grantDepartment } from './rbac-admin';
import { createLead, updateLead, addFollowup, createCollege, recordVisit, handleListLeads, handleListColleges } from './sales';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
let app: PrismaClient;
const ledger = new PgFixtureLedger('platform');
const PREFIX = 'RBT-PL-';
let founder = '';

async function mkEmp(departmentId: string | null = null) {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  ledger.trackEmployee(id);
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt", "departmentId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, now(), $5::uuid, now())`,
    id, code, `PL Test ${t}`, `rbt-pl-${t}@example.test`, departmentId);
  return id;
}
async function assign(employeeId: string, ...roles: string[]) {
  // Wave A: ADMIN (system-assigned) goes through the owner-run procedure; other roles are inserted directly.
  for (const role of roles) await ownerAssignRole(owner, employeeId, role, founder, 'platform pg test');
  return employeeId;
}
async function ctxOf(id: string): Promise<ActorContext> {
  const r = loadActorContext(id, await loadActorData(app, id));
  assert.ok(r.ok, JSON.stringify(r));
  return r.ctx;
}
const db = () => app as unknown as OpsDb;
const as = (ctx: ActorContext) => ({ authorize: async () => ({ ok: true as const, ctx }), db: db() });
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof OpsError) return e.status;
    throw e;
  }
};
const ORIGIN = 'http://localhost:3000';
const get = (url: string) => new Request(`${ORIGIN}${url}`);
const patch = (url: string, body: unknown) => new Request(`${ORIGIN}${url}`, { method: 'PATCH', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(body) });

let SD = '', SE = '', SE2 = '', ADMIN = '', T = '', D = '', OUT = '';

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  await requirePgBaseline(owner, 'platform', ['original-11', 'phase-9.1', 'wave-a', 'wave-a-fix1', 'wave-a-fix1-history', 'admin-delegation-policy', 'sales-batch1']);
  app = await connectPgTest('app', targets.app!);
  founder = await mkEmp();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'platform pg test Founder (system procedure)', now() - interval '1 second'
     FROM public."Role" r WHERE r."code" = 'FOUNDER'`, randomUUID(), founder);
  SD = await assign(await mkEmp(), 'SALES_DIRECTOR');
  SE = await assign(await mkEmp(), 'SALES_EMPLOYEE');
  SE2 = await assign(await mkEmp(), 'SALES_EMPLOYEE');
  ADMIN = await assign(await mkEmp(), 'ADMIN');
  T = await assign(await mkEmp(), 'EMPLOYEE');
  D = await assign(await mkEmp(), 'DIRECTOR');
  OUT = await assign(await mkEmp(), 'EMPLOYEE');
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

const lead = (name: string) => ({ clientName: name, contactPerson: 'Dr. Test', phone: '+91 90000 00000', email: 'contact@example.test', interestedService: 'FDP', pillar: 'EDUCATION' });

test('sales: employee owns their leads; director reassigns; assignee is notified; outsiders see nothing', { skip }, async () => {
  const se = await ctxOf(SE);
  const mine = await createLead(db(), se, lead(`PL Lead ${randomUUID().slice(0, 6)}`), null);
  assert.equal(mine.assignedTo?.id, SE);
  assert.equal(await status(createLead(db(), se, { ...lead('x'), assignedToId: SE2 }, null)), 403, 'own leads only');
  const sd = await ctxOf(SD);
  const forSe2 = await createLead(db(), sd, { ...lead(`PL Lead ${randomUUID().slice(0, 6)}`), assignedToId: SE2 }, null);
  assert.equal(await status(updateLead(db(), se, forSe2.id, { notes: 'peek' }, null)), 404, "another employee's lead");
  assert.equal(await status(createLead(db(), sd, { ...lead('x'), assignedToId: T }, null)), 422, 'assignee without sales access');
  // SE sees only their own lead in the list.
  const res = await handleListLeads(get('/api/sales/leads?pageSize=100'), as(se));
  const body = (await res.json()) as { leads: { id: string; assignedTo: { id: string } }[] };
  assert.ok(body.leads.every((l) => l.assignedTo.id === SE));
  assert.ok(body.leads.some((l) => l.id === mine.id));
  // Reassign SE2's lead to SE: SE is notified.
  await updateLead(db(), sd, forSe2.id, { assignedToId: SE }, null);
  const inbox = (await (await handleListNotifications(get('/api/notifications?unread=true&type=SALES'), as(se))).json()) as { notifications: { id: string; linkUrl: string }[]; unread: number };
  const n = inbox.notifications.find((x) => x.linkUrl === `/sales/leads/${forSe2.id}`);
  assert.ok(n, 'assignment notification');
  assert.equal((await handleMarkRead(patch('/api/notifications', { ids: [n.id] }), as(se))).status, 200);
  // Another person cannot mark SE's notification read (the update is filtered to the caller's rows).
  const other = await (await handleMarkRead(patch('/api/notifications', { ids: [n.id] }), as(await ctxOf(SE2)))).json() as { updated: number };
  assert.equal(other.updated, 0);
  // Stage history and follow-ups.
  assert.equal(await status(updateLead(db(), sd, mine.id, { currentStage: 'LOST' }, null)), 400);
  await updateLead(db(), se, mine.id, { currentStage: 'CONTACTED' }, null);
  await addFollowup(db(), se, mine.id, { interactionType: 'CALL', summary: 'Discussed FDP calendar', outcome: 'POSITIVE' }, null);
  assert.equal(await status(updateLead(db(), se, mine.id, { currentStage: 'CONVERTED' }, null)), 409, 'quote-dependent close is reserved for Batch 2');
  const lost = await updateLead(db(), se, mine.id, { currentStage: 'LOST', lostReason: 'Timing not suitable' }, null);
  assert.equal(lost.currentStage, 'LOST');
  assert.equal(await status(addFollowup(db(), se, mine.id, { interactionType: 'CALL', summary: 'x', outcome: 'NEUTRAL' }, null)), 409);
  const audits = await owner.$queryRawUnsafe<{ action: string }[]>(`SELECT "action" FROM public."AuditLog" WHERE "entityId" = $1 ORDER BY "createdAt", "id"`, mine.id);
  assert.deepEqual(new Set(audits.map((a) => a.action)), new Set(['SALES_LEAD_CREATE', 'SALES_FOLLOWUP_CREATE', 'SALES_LEAD_STAGE', 'SALES_LEAD_LOST']));
});

test('colleges: only the ORG sales manager creates; every sales holder searches; visits belong to the visitor', { skip }, async () => {
  const name = `PL College ${randomUUID().slice(0, 8)}`;
  assert.equal(await status(createCollege(db(), await ctxOf(SE), { name, state: 'Maharashtra', city: 'Pune' }, null)), 403);
  const c = await createCollege(db(), await ctxOf(SD), { name, state: 'Maharashtra', city: 'Pune' }, null);
  const found = (await (await handleListColleges(get(`/api/sales/colleges?q=${encodeURIComponent(name.toLowerCase())}`), as(await ctxOf(SE)))).json()) as { colleges: { id: string }[] };
  assert.deepEqual(found.colleges.map((x) => x.id), [c.id]);
  const v = await recordVisit(db(), await ctxOf(SE), { collegeId: c.id, visitDate: new Date(Date.now() - 3_600_000), contactPersonName: 'Prof. X', contactDesignation: 'TPO', purpose: 'Follow-up', discussionDetails: 'Introduced FDP programme' }, null);
  assert.equal(v.visitedBy.id, SE);
  assert.equal((await handleListColleges(get('/api/sales/colleges'), as(await ctxOf(T)))).status, 403, 'no sales access');
});

test('RBAC admin: Admin assigns and revokes a covered role; self, Founder target and uncovered roles refused (app + database)', { skip }, async () => {
  const admin = await ctxOf(ADMIN);
  assert.equal(await status(assignRole(db(), admin, ADMIN, 'EMPLOYEE', 'self assignment attempt', null)), 403, 'own roles');
  assert.equal(await status(assignRole(db(), admin, founder, 'EMPLOYEE', 'founder target attempt', null)), 403, "Founder's roles");
  assert.equal(await status(assignRole(db(), admin, OUT, 'FOUNDER', 'protected role attempt', null)), 403, 'protected role');
  assert.equal(await status(assignRole(db(), admin, OUT, 'FINANCE', 'finance attempt', null)), 403, 'Finance by Admin');
  assert.equal(await status(assignRole(db(), admin, OUT, 'SALES_DIRECTOR', 'uncovered role attempt', null)), 403, 'Admin does not hold sales.* so cannot delegate it');
  // Approved rule: a role only if the assigner holds every permission of it. ADMIN fully covers only EMPLOYEE and ADMIN.
  assert.equal(await status(assignRole(db(), admin, OUT, 'MANAGER', 'uncovered role attempt', null)), 403, 'Admin lacks the manager-stage permissions');
  const NEW = await mkEmp();
  const a = await assignRole(db(), admin, NEW, 'EMPLOYEE', 'New joiner onboarding', null);
  assert.equal(await status(assignRole(db(), admin, NEW, 'EMPLOYEE', 'duplicate', null)), 409);
  assert.ok((await ctxOf(NEW)).roles.has('EMPLOYEE'));
  await revokeRole(db(), admin, a.id, 'Role ended for test', null);
  assert.equal(await status(revokeRole(db(), admin, a.id, 'again', null)), 409);
  assert.ok(!(await ctxOf(NEW)).roles.has('EMPLOYEE'));
  const row = await owner.$queryRawUnsafe<{ assignedById: string; revokedById: string }[]>(`SELECT "assignedById"::text AS "assignedById", "revokedById"::text AS "revokedById" FROM public."EmployeeRole" WHERE "id" = $1::uuid`, a.id);
  assert.deepEqual(row[0], { assignedById: ADMIN, revokedById: ADMIN });
  const dept = await owner.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS id FROM public."Department" ORDER BY "createdAt" LIMIT 1`);
  if (dept[0]) {
    assert.equal(await status(grantDepartment(db(), await ctxOf(SE), OUT, 'tasks.view', dept[0].id, 'not an admin', null)), 403);
  }
});

test('reports: Admin (ORG) and Director (tree) run every report type on the real schema; Sales/Employee refused', { skip }, async () => {
  for (const who of [ADMIN, D]) {
    const ctx = await ctxOf(who);
    for (const type of ['attendance', 'leave', 'tasks', 'dailyreports', 'meetings']) {
      const res = await handleReport(get(`/api/reports?type=${type}&from=2026-01-01&to=2026-12-31`), as(ctx));
      assert.equal(res.status, 200, `${who === ADMIN ? 'ADMIN' : 'DIRECTOR'} ${type}: ${await res.clone().text()}`);
    }
  }
  for (const who of [SE, T]) assert.equal((await handleReport(get('/api/reports?type=tasks&from=2026-01-01&to=2026-01-31'), as(await ctxOf(who)))).status, 403);
});

test('notifications: notify writes only for active non-actor recipients through the runtime login', { skip }, async () => {
  const n = await app.$transaction((tx) => notify(tx as never, ADMIN, [T, T, ADMIN], { type: 'SYSTEM', title: `PL ${randomUUID().slice(0, 6)}`, message: 'm', linkUrl: null }));
  assert.equal(n, 1);
});
