// Phase 9.1 real-PostgreSQL tests for the core operations services, run as the RUNTIME login (awfishub_t_app), so real
// privileges, RLS, triggers (rbac_attendance_correction_guard, rbac_leave_approval_guard, append-only history) and row
// locks apply. Actors' RBAC data comes from the real catalogue through authz-data.
// Opt-in: skipped unless AWFISHUB_PG_TEST_URL and AWFISHUB_PG_TEST_APP_URL are set; the harness refuses any target other
// than localhost:5432/awfishub_migration_check. Fixtures: RBT-CO-<run>-* employees in a run-scoped PgFixtureLedger
// (roles revoked, employees deactivated in after()). Business rows (attendance, corrections, tasks, reports, meetings,
// leave) of those fixture employees remain, as every audit/history row does.
// Leave tests need the Phase 9.1 migration (LeaveRequest.halfDayPortion); they are skipped, and reported as skipped, on a
// test database where it has not been applied. Run this file on its own (not in parallel with the other .pg suites).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets } from '../pg-test-harness';
import { loadActorData } from '../authz-data';
import { loadActorContext, type ActorContext } from '../authz-core';
import { OpsError, orgToday, type OpsDb } from './core';
import { checkIn, checkOut, requestCorrection, reviewCorrection, adminCorrection } from './attendance';
import { createTask, updateTask } from './tasks';
import { submitReport, changeReport } from './daily-reports';
import { createMeeting, addActionItem, updateActionItem, changeParticipants } from './meetings';
import { createLeave, decideLeave, cancelLeave } from './leave';
import { updateReportingLine, reportingTargetCheck } from '../reporting-mutations';
import type { EmployeeDb } from '../employee-mutations';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
let app: PrismaClient;
const ledger = new PgFixtureLedger('core-ops');
const PREFIX = 'RBT-CO-';
let founder = '';
let leaveSkip: string | false = 'not checked';
// Follow-up migrations detected on the target database (absent on the original 11-migration test database).
let managerTasksManage = false, hrStepGuard = false, oneStageIndex = false;

async function mkEmp(opts: { manager?: string | null; director?: string | null } = {}) {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  ledger.trackEmployee(id);
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt",
                                   "reportingManagerId", "reportingDirectorId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, now(), $5::uuid, $6::uuid, now())`,
    id, code, `CO Test ${t}`, `rbt-co-${t}@example.test`, opts.manager ?? null, opts.director ?? null);
  return id;
}
async function assign(employeeId: string, ...roles: string[]) {
  // Wave A: ADMIN (system-assigned) goes through the owner-run procedure; other roles are inserted directly.
  for (const role of roles) await ownerAssignRole(owner, employeeId, role, founder, 'core-ops pg test');
  return employeeId;
}
async function ctxOf(id: string): Promise<ActorContext> {
  const r = loadActorContext(id, await loadActorData(app, id));
  assert.ok(r.ok, JSON.stringify(r));
  return r.ctx;
}
const db = () => app as unknown as OpsDb;
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof OpsError) return e.status;
    throw e;
  }
};
const audits = (entityId: string) => owner.$queryRawUnsafe<{ action: string; userId: string }[]>(
  `SELECT "action", "userId"::text AS "userId" FROM public."AuditLog" WHERE "entityId" = $1 ORDER BY "createdAt", "id"`, entityId);
const daysAgo = (n: number) => orgToday(new Date(Date.now() - n * 86_400_000));

// Team: manager M (MANAGER) with reports E1, E2; HR; ADMIN; Director D (DIRECTOR) over M's tree; Operations Head OH.
let M = '', E1 = '', E2 = '', HR = '', ADMIN = '', D = '', OH = '', OTHER = '';

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  await requirePgBaseline(owner, 'core-ops', ['original-11', 'phase-9.1', 'wave-a', 'wave-a-fix1', 'wave-a-fix1-history', 'admin-delegation-policy']);
  app = await connectPgTest('app', targets.app!);
  founder = await mkEmp();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'core-ops pg test Founder (system procedure)', now() - interval '1 second'
     FROM public."Role" r WHERE r."code" = 'FOUNDER'`, randomUUID(), founder);
  D = await assign(await mkEmp(), 'DIRECTOR');
  M = await assign(await mkEmp({ manager: D, director: D }), 'MANAGER');
  E1 = await assign(await mkEmp({ manager: M, director: D }), 'EMPLOYEE');
  E2 = await assign(await mkEmp({ manager: M, director: D }), 'EMPLOYEE');
  HR = await assign(await mkEmp(), 'HR');
  ADMIN = await assign(await mkEmp(), 'ADMIN');
  OH = await assign(await mkEmp(), 'OPERATIONS_HEAD');
  OTHER = await assign(await mkEmp({ manager: await assign(await mkEmp(), 'MANAGER') }), 'EMPLOYEE');
  const col = await owner.$queryRawUnsafe<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'LeaveRequest' AND column_name = 'halfDayPortion'`);
  leaveSkip = col[0]?.n === 1 ? false : 'Phase 9.1 migration 20261211100000_leave_half_day is not applied to this test database';
  const f = await owner.$queryRawUnsafe<{ mgr: boolean; hr: boolean; uq: boolean }[]>(
    `SELECT EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" JOIN public."Permission" p ON p."id" = rp."permissionId"
                    WHERE r."code" = 'MANAGER' AND p."code" = 'tasks.manage') AS mgr,
            EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'AttendanceCorrectionRequest_hr_step_guard') AS hr,
            EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'LeaveApproval_leaveRequestId_actorId_key') AS uq`);
  managerTasksManage = !!f[0]?.mgr;
  hrStepGuard = !!f[0]?.hr;
  oneStageIndex = !!f[0]?.uq;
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

// ========================= attendance =========================

test('attendance: own check-in once per day, check-out once, work hours computed, both audited', { skip }, async () => {
  const e = await assign(await mkEmp({ manager: M }), 'EMPLOYEE');
  const morning = new Date(Date.now() - 4 * 3_600_000);
  const a = await checkIn(db(), e, 'on site', null, morning);
  assert.equal(await status(checkIn(db(), e, null, null, morning)), 409, 'duplicate check-in');
  const out = await checkOut(db(), e, null, new Date(morning.getTime() + 3 * 3_600_000));
  assert.equal(out.workHours, 3);
  assert.equal(await status(checkOut(db(), e, null)), 409, 'duplicate check-out');
  assert.deepEqual((await audits(a.id)).map((r) => r.action), ['ATTENDANCE_CHECK_IN', 'ATTENDANCE_CHECK_OUT']);
});

test('D2 within 7 days: the reporting manager approves and the correction is applied; originals and history are kept', { skip }, async () => {
  const day = daysAgo(2);
  const c = await requestCorrection(db(), E1, { workDate: day, reason: 'Forgot to check in', requestedCheckInTime: new Date(`${day}T09:30:00+05:30`), requestedCheckOutTime: new Date(`${day}T18:00:00+05:30`), requestedStatus: 'PRESENT' }, null);
  assert.equal(c.status, 'PENDING');
  assert.equal(await status(requestCorrection(db(), E1, { workDate: day, reason: 'again', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'LATE' }, null)), 409, 'duplicate pending request');
  assert.equal(await status(reviewCorrection(db(), await ctxOf(E1), c.id, 'APPROVE', null, null)), 403, 'own request');
  assert.equal(await status(reviewCorrection(db(), await ctxOf(OTHER), c.id, 'APPROVE', null, null)), 403, 'no review permission');
  assert.equal(await status(reviewCorrection(db(), await ctxOf(HR), c.id, 'APPROVE', null, null)), 403, 'HR does not hold the review permission (catalogue)');
  const done = await reviewCorrection(db(), await ctxOf(M), c.id, 'APPROVE', 'ok', null);
  assert.equal(done.status, 'APPLIED');
  assert.ok(done.attendanceId && done.appliedAt && done.reviewerId === M);
  assert.equal(done.previousStatus, null, 'no attendance existed: the original (absence) is recorded');
  const att = await owner.$queryRawUnsafe<{ status: string; workHours: number }[]>(`SELECT "status", "workHours" FROM public."Attendance" WHERE "id" = $1::uuid`, done.attendanceId);
  assert.deepEqual(att[0], { status: 'PRESENT', workHours: 8.5 });
  assert.deepEqual((await audits(c.id)).map((r) => r.action), ['ATTENDANCE_CORRECTION_REQUEST', 'ATTENDANCE_CORRECTION_APPLY']);
  assert.equal(await status(reviewCorrection(db(), await ctxOf(M), c.id, 'APPROVE', null, null)), 409, 'a decided request cannot be decided again');
});

test('D2 older than 7 days at review: the manager approval awaits HR; only HR (admin) completes it; the manager cannot', { skip }, async () => {
  const day = daysAgo(7); // still fileable today; reviewed "tomorrow" it is 8 days old
  const tomorrow = orgToday(new Date(Date.now() + 86_400_000));
  const c = await requestCorrection(db(), E2, { workDate: day, reason: 'Wrong status', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'HALF_DAY' }, null);
  const mgr = await reviewCorrection(db(), await ctxOf(M), c.id, 'APPROVE', 'Confirmed', null, tomorrow);
  assert.equal(mgr.status, 'ESCALATED');
  assert.equal(mgr.appliedAt, null, 'not applied without HR');
  assert.equal(await status(reviewCorrection(db(), await ctxOf(M), c.id, 'HR_APPROVE', null, null, tomorrow)), 403, 'the manager is not HR');
  assert.equal(await status(reviewCorrection(db(), await ctxOf(M), c.id, 'APPROVE', null, null, tomorrow)), 409, 'not pending any more');
  const hr = await reviewCorrection(db(), await ctxOf(HR), c.id, 'HR_APPROVE', 'Verified with records', null, tomorrow);
  assert.equal(hr.status, 'APPLIED');
  assert.equal(hr.escalatedToId, HR);
  assert.equal(hr.reviewerId, M, 'the manager review stays recorded');
});

test('follow-up 1: the database guards the HR step of an escalated correction (runtime login, application bypassed)', { skip }, async (t) => {
  if (!hrStepGuard) return t.skip('follow-up migration 20261211110000_attendance_correction_hr_guard is not applied to this test database');
  const day = daysAgo(7);
  const tomorrow = orgToday(new Date(Date.now() + 86_400_000));
  const c = await requestCorrection(db(), E1, { workDate: day, reason: 'HR step guard', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'LATE' }, null);
  assert.equal((await reviewCorrection(db(), await ctxOf(M), c.id, 'APPROVE', 'Confirmed', null, tomorrow)).status, 'ESCALATED');
  const upd = (data: Record<string, unknown>) => app.attendanceCorrectionRequest.update({ where: { id: c.id }, data });
  await assert.rejects(upd({ status: 'APPLIED', appliedAt: new Date(), escalatedToId: M }), /attendance\.correction\.admin|23514|42501|P0001/i, 'non-admin escalatedToId');
  await assert.rejects(upd({ escalatedToId: HR }), /23514|42501|P0001|ESCALATED/i, 'escalatedToId without completing');
  await assert.rejects(upd({ reviewerId: E2 }), /23514|42501|P0001|reviewer/i, 'reviewer identity is immutable while escalated');
  await assert.rejects(upd({ status: 'APPROVED' }), /23514|42501|P0001|ESCALATED/i, 'ESCALATED -> APPROVED');
  const hr = await reviewCorrection(db(), await ctxOf(HR), c.id, 'HR_REJECT', 'Records disagree', null, tomorrow);
  assert.equal(hr.status, 'REJECTED');
  assert.equal(hr.escalatedToId, HR);
  assert.equal(hr.reviewerId, M);
  await assert.rejects(upd({ escalatedToId: ADMIN }), /./, 'escalatedToId is set once');
});

test('D2 the database refuses an employee request older than 7 days even if the application were bypassed', { skip }, async () => {
  await assert.rejects(app.attendanceCorrectionRequest.create({ data: { employeeId: E1, workDate: daysAgo(9), kind: 'EMPLOYEE_REQUEST', createdById: E1, reason: 'x', requestedStatus: 'PRESENT' } }),
    /previous 7 calendar days|23514|check_violation/);
});

test('D2 concurrent manager approvals: exactly one applies', { skip }, async () => {
  const day = daysAgo(1);
  const c = await requestCorrection(db(), E1, { workDate: day, reason: 'race', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'LATE' }, null);
  const mctx = await ctxOf(M);
  const results = await Promise.all([1, 2].map(() => status(reviewCorrection(db(), mctx, c.id, 'APPROVE', null, null))));
  assert.deepEqual(results.sort(), [200, 409]);
});

test('HR administrative correction: applied at once and audited with before/after; the Founder\'s record is refused', { skip }, async () => {
  const day = daysAgo(20);
  const r = await adminCorrection(db(), await ctxOf(HR), E2, { workDate: day, reason: 'Payroll audit finding', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'ABSENT' }, null);
  assert.equal(r.status, 'APPLIED');
  assert.equal(r.kind, 'HR_ADMIN_CORRECTION');
  assert.deepEqual((await audits(r.id)).map((a) => a.action), ['ATTENDANCE_ADMIN_CORRECTION']);
  assert.equal(await status(adminCorrection(db(), await ctxOf(HR), founder, { workDate: day, reason: 'x', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'ABSENT' }, null)), 403);
});

// ========================= tasks =========================

test('tasks: a manager assigns within direct reports only; creator and department come from the server', { skip }, async () => {
  const mctx = await ctxOf(M);
  const t = await createTask(db(), mctx, { title: 'Prepare deck', description: '', assignedToId: E1, priority: 'HIGH', deadline: new Date(Date.now() + 7 * 86_400_000) }, null);
  assert.equal(t.assignedById, M);
  assert.equal(await status(createTask(db(), mctx, { title: 'x', description: '', assignedToId: OTHER, priority: 'LOW', deadline: new Date() }, null)), 404, 'outside scope');
  // Assignee workflow. With follow-up migration 20261211130000 the manager approves its own task; without it, a Director.
  await updateTask(db(), await ctxOf(E1), t.id, { status: 'IN_PROGRESS', progressPercentage: 40 }, null);
  assert.equal(await status(updateTask(db(), await ctxOf(E2), t.id, { status: 'SUBMITTED_FOR_REVIEW' }, null)), 404, 'another employee cannot see it');
  await updateTask(db(), await ctxOf(E1), t.id, { status: 'SUBMITTED_FOR_REVIEW' }, null);
  const dctx = await ctxOf(D);
  const approver = managerTasksManage ? mctx : dctx;
  if (!managerTasksManage) assert.equal(await status(updateTask(db(), mctx, t.id, { action: 'APPROVE' }, null)), 403);
  const done = await updateTask(db(), approver, t.id, { action: 'APPROVE', comment: 'Good' }, null);
  assert.equal(done.row.status, 'COMPLETED');
  assert.equal(await status(updateTask(db(), approver, t.id, { action: 'APPROVE' }, null)), 409, 'duplicate approval');
  assert.equal(await status(updateTask(db(), await ctxOf(E1), t.id, { status: 'IN_PROGRESS' }, null)), 409, 'closed task');
  const reopened = await updateTask(db(), approver, t.id, { action: 'REOPEN' }, null);
  assert.equal(reopened.row.status, 'IN_PROGRESS');
  assert.deepEqual((await audits(t.id)).map((a) => a.action), ['TASK_CREATE', 'TASK_UPDATE', 'TASK_UPDATE', 'TASK_APPROVE', 'TASK_REOPEN']);
});

test('follow-up 2: a manager never overrides a Director-assigned task for a direct report', { skip }, async () => {
  const dctx = await ctxOf(D);
  const t = await createTask(db(), dctx, { title: 'Director task', description: '', assignedToId: E1, priority: 'HIGH', deadline: new Date(Date.now() + 7 * 86_400_000) }, null);
  await updateTask(db(), await ctxOf(E1), t.id, { status: 'SUBMITTED_FOR_REVIEW' }, null);
  const mctx = await ctxOf(M);
  for (const action of ['APPROVE', 'REQUEST_CHANGES', 'CANCEL', 'REOPEN'] as const) {
    assert.equal(await status(updateTask(db(), mctx, t.id, { action, comment: 'x' }, null)), 403, action);
  }
  assert.equal(await status(updateTask(db(), mctx, t.id, { title: 'Renamed' }, null)), 403, 'edit');
  assert.equal(await status(updateTask(db(), mctx, t.id, { assignedToId: E2 }, null)), 403, 'reassign');
  assert.equal((await updateTask(db(), dctx, t.id, { action: 'APPROVE' }, null)).row.status, 'COMPLETED');
});

// ========================= daily reports =========================

test('daily reports: one per date, the manager reviews, the author cannot review, outsiders cannot see', { skip }, async () => {
  const day = daysAgo(1);
  const r = await submitReport(db(), E1, day, { workDescription: 'Calls', tasksWorkedOn: '["a"]' }, null);
  await assert.rejects(submitReport(db(), E1, day, { workDescription: 'again' }, null), (e: unknown) => (e as { code?: string }).code === 'P2002');
  assert.equal(await status(changeReport(db(), await ctxOf(E1), r.id, { review: { status: 'REVIEWED', comment: null } }, null)), 403);
  assert.equal(await status(changeReport(db(), await ctxOf(OTHER), r.id, { edit: { workDescription: 'x' } }, null)), 404);
  // ADMIN sees every report (dailyreports.view ORG) but holds no review permission in the catalogue.
  assert.equal(await status(changeReport(db(), await ctxOf(ADMIN), r.id, { review: { status: 'REVIEWED', comment: null } }, null)), 403);
  const rv = await changeReport(db(), await ctxOf(M), r.id, { review: { status: 'CHANGES_REQUESTED', comment: 'Add numbers' } }, null);
  assert.equal(rv.status, 'CHANGES_REQUESTED');
  const ed = await changeReport(db(), await ctxOf(E1), r.id, { edit: { workDescription: 'Calls: 12' } }, null);
  assert.equal(ed.status, 'SUBMITTED');
  await changeReport(db(), await ctxOf(M), r.id, { review: { status: 'REVIEWED', comment: null } }, null);
  assert.equal(await status(changeReport(db(), await ctxOf(E1), r.id, { edit: { workDescription: 'late edit' } }, null)), 409);
});

// ========================= meetings =========================

test('meetings: a Director invites within the reporting tree; participants see it; outsiders do not; action items by participants', { skip }, async () => {
  const dctx = await ctxOf(D);
  const m = await createMeeting(db(), dctx, { title: 'Weekly', meetingType: 'DIRECTOR_REVIEW', agenda: 'Status', scheduledAt: new Date(Date.now() + 86_400_000), participantIds: [M, E1] }, null);
  assert.equal(m.hostId, D);
  assert.equal(await status(createMeeting(db(), dctx, { title: 'x', meetingType: 'ONE_TO_ONE', agenda: 'a', scheduledAt: new Date(), participantIds: [OTHER] }, null)), 404, 'outside the tree');
  const visible = async (who: string) => (await app.meeting.count({ where: { id: m.id, OR: [{ hostId: who }, { participants: { some: { employeeId: who } } }] } })) === 1;
  assert.ok(await visible(E1));
  assert.ok(!(await visible(OTHER)));
  assert.equal(await status(addActionItem(db(), dctx, m.id, { title: 'x', assignedToId: E2, deadline: new Date() }, null)), 422, 'not a participant');
  const item = await addActionItem(db(), dctx, m.id, { title: 'Send notes', assignedToId: E1, deadline: new Date(Date.now() + 86_400_000) }, null);
  assert.equal(await status(updateActionItem(db(), await ctxOf(M), item.id, { status: 'COMPLETED' }, null)), 403, 'a participant who is not the assignee');
  assert.equal(await status(updateActionItem(db(), await ctxOf(E1), item.id, { title: 'changed' }, null)), 403, 'the assignee cannot edit');
  assert.equal((await updateActionItem(db(), await ctxOf(E1), item.id, { status: 'IN_PROGRESS' }, null)).status, 'IN_PROGRESS');
  assert.equal(await status(changeParticipants(db(), dctx, m.id, { add: [], remove: [E1], attendance: [] }, null)), 409, 'open action item');
  assert.equal(await status(changeParticipants(db(), await ctxOf(E1), m.id, { add: [E2], remove: [], attendance: [] }, null)), 403, 'no meetings.manage');
});

// ========================= leave (needs the Phase 9.1 migration) =========================

const leaveInput = (start: string, end = start) => ({ leaveType: 'CASUAL' as 'CASUAL' | 'UNPAID', startDate: start, endDate: end, halfDayPortion: null, totalDays: 1, reason: 'Family event' });

test('D1 leave: manager -> HR -> Operations Head, no self-approval, no stage skipping, one decider per stage', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const day = orgToday(new Date(Date.now() + 30 * 86_400_000));
  const lr = await createLeave(db(), E1, leaveInput(day), null);
  assert.equal(lr.currentStage, 'MANAGER');
  assert.equal(await status(decideLeave(db(), await ctxOf(HR), lr.id, 'APPROVE', null, null)), 403, 'HR cannot skip the manager');
  assert.equal(await status(decideLeave(db(), await ctxOf(E1), lr.id, 'APPROVE', null, null)), 403, 'self');
  await decideLeave(db(), await ctxOf(M), lr.id, 'APPROVE', null, null);
  assert.equal(await status(decideLeave(db(), await ctxOf(OH), lr.id, 'APPROVE', null, null)), 403, 'Operations cannot skip HR');
  await decideLeave(db(), await ctxOf(HR), lr.id, 'APPROVE', 'Reviewed by HR', null);
  const done = await decideLeave(db(), await ctxOf(OH), lr.id, 'APPROVE', null, null);
  assert.equal(done.status, 'APPROVED');
  assert.equal(done.approvals.length, 3);
});

test('D1 leave: concurrent manager approvals record exactly one decision', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const day = orgToday(new Date(Date.now() + 60 * 86_400_000));
  const lr = await createLeave(db(), E2, leaveInput(day), null);
  const mctx = await ctxOf(M);
  const results = await Promise.all([1, 2].map(() => status(decideLeave(db(), mctx, lr.id, 'APPROVE', null, null))));
  assert.deepEqual(results.sort(), [200, 403]); // the second finds the stage moved on, and M has no HR permission
  const rows = await owner.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM public."LeaveApproval" WHERE "leaveRequestId" = $1::uuid`, lr.id);
  assert.equal(rows[0].n, 1);
});

test('D1/D3 leave: overlap refused, own cancellation while pending, missing manager refused, half day stored', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const day = orgToday(new Date(Date.now() + 90 * 86_400_000));
  const lr = await createLeave(db(), E1, leaveInput(day), null);
  assert.equal(await status(createLeave(db(), E1, leaveInput(day), null)), 409, 'overlap');
  assert.equal(await status(cancelLeave(db(), E2, lr.id, null)), 404, "someone else's request");
  assert.equal((await cancelLeave(db(), E1, lr.id, null)).status, 'CANCELLED');
  assert.equal(await status(cancelLeave(db(), E1, lr.id, null)), 409);
  assert.equal(await status(createLeave(db(), founder, leaveInput(day), null)), 403, 'the Founder has no leave workflow');
  assert.equal(await status(createLeave(db(), D, leaveInput(day), null)), 409, 'no reporting manager');
  const half = await createLeave(db(), E2, { ...leaveInput(orgToday(new Date(Date.now() + 120 * 86_400_000))), halfDayPortion: 'SECOND_HALF', totalDays: 0.5 }, null);
  assert.equal(half.halfDayPortion, 'SECOND_HALF');
  await assert.rejects(owner.$executeRawUnsafe(`UPDATE public."LeaveRequest" SET "leaveType" = 'HALF_DAY' WHERE "id" = $1::uuid`, half.id), /leave_type_check|23514/);
});

// ========================= Phase 9.1 follow-up =========================

const half = (day: string, portion: 'FIRST_HALF' | 'SECOND_HALF') => ({ ...leaveInput(day), halfDayPortion: portion, totalDays: 0.5 });

test('follow-up 3: the Founder is refused leave creation even with a reporting manager set', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const day = orgToday(new Date(Date.now() + 150 * 86_400_000));
  assert.equal(await status(createLeave(db(), founder, leaveInput(day), null)), 403, 'no manager');
  await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "reportingManagerId" = $2::uuid WHERE "id" = $1::uuid`, founder, M);
  try {
    assert.equal(await status(createLeave(db(), founder, leaveInput(day), null)), 403, 'manager set');
  } finally {
    await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "reportingManagerId" = NULL WHERE "id" = $1::uuid`, founder);
  }
  const n = await owner.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM public."LeaveRequest" WHERE "employeeId" = $1::uuid`, founder);
  assert.equal(n[0].n, 0);
});

test('follow-up 4/5: no maximum length; half-day overlap matrix, including concurrent requests', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const E = await assign(await mkEmp({ manager: M, director: D }), 'EMPLOYEE');
  const d1 = orgToday(new Date(Date.now() + 200 * 86_400_000));
  const d2 = orgToday(new Date(Date.now() + 201 * 86_400_000));
  const d3 = orgToday(new Date(Date.now() + 202 * 86_400_000));
  // Same half twice, concurrently: exactly one succeeds (employee-row lock).
  assert.deepEqual((await Promise.all([1, 2].map(() => status(createLeave(db(), E, half(d1, 'FIRST_HALF'), null))))).sort(), [200, 409]);
  assert.equal(await status(createLeave(db(), E, half(d1, 'SECOND_HALF'), null)), 200, 'other half coexists');
  assert.equal(await status(createLeave(db(), E, leaveInput(d1), null)), 409, 'full day over half days');
  // Different halves, concurrently: both succeed.
  assert.deepEqual((await Promise.all([half(d2, 'FIRST_HALF'), half(d2, 'SECOND_HALF')].map((i) => status(createLeave(db(), E, i, null))))).sort(), [200, 200]);
  // Full day first, then either half: conflict.
  await createLeave(db(), E, leaveInput(d3), null);
  assert.equal(await status(createLeave(db(), E, half(d3, 'FIRST_HALF'), null)), 409);
  assert.equal(await status(createLeave(db(), E, half(d3, 'SECOND_HALF'), null)), 409);
  // No maximum: a 400-day request is accepted.
  const s = orgToday(new Date(Date.now() + 400 * 86_400_000));
  const e = orgToday(new Date(Date.now() + 799 * 86_400_000));
  assert.equal(await status(createLeave(db(), E, { ...leaveInput(s, e), leaveType: 'UNPAID' as const, totalDays: 400 }, null)), 200);
});

test('follow-up 6: one person decides one stage (application and database), escalation keeps HR and Operations', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const X = await assign(await mkEmp({ manager: D, director: D }), 'MANAGER', 'HR');
  const E = await assign(await mkEmp({ manager: X, director: D }), 'EMPLOYEE');
  const lr = await createLeave(db(), E, leaveInput(orgToday(new Date(Date.now() + 210 * 86_400_000))), null);
  const xctx = await ctxOf(X);
  await decideLeave(db(), xctx, lr.id, 'APPROVE', null, null);
  assert.equal(await status(decideLeave(db(), xctx, lr.id, 'APPROVE', null, null)), 403, 'X cannot also decide the HR stage');
  if (oneStageIndex) {
    await assert.rejects(app.leaveApproval.create({ data: { leaveRequestId: lr.id, stage: 'HR', actorId: X, decision: 'APPROVED' } }),
      /LeaveApproval_leaveRequestId_actorId_key|P2002|23505|unique/i, 'database refuses a second stage by the same person');
  }
  // Escalation: HR escalates, the Director decides, Operations Head is still required.
  const lr2 = await createLeave(db(), E, leaveInput(orgToday(new Date(Date.now() + 220 * 86_400_000))), null);
  await decideLeave(db(), xctx, lr2.id, 'APPROVE', null, null);
  const esc = await decideLeave(db(), await ctxOf(HR), lr2.id, 'ESCALATE', 'Needs director view', null);
  assert.equal(esc.currentStage, 'DIRECTOR_ESCALATION');
  const afterD = await decideLeave(db(), await ctxOf(D), lr2.id, 'APPROVE', 'Fine', null);
  assert.equal(afterD.currentStage, 'OPERATIONS_HEAD', 'escalation does not bypass Operations Head');
  assert.equal(afterD.status, 'PENDING');
  const done = await decideLeave(db(), await ctxOf(OH), lr2.id, 'APPROVE', null, null);
  assert.equal(done.status, 'APPROVED');
  assert.deepEqual(done.approvals.map((a: { stage: string }) => a.stage), ['MANAGER', 'HR', 'DIRECTOR_ESCALATION', 'OPERATIONS_HEAD']);
});

test('follow-up 7: a deactivated manager does not skip the manager stage; the replacement manager decides it', { skip }, async (t) => {
  if (leaveSkip) return t.skip(String(leaveSkip));
  const M2 = await assign(await mkEmp({ manager: D, director: D }), 'MANAGER');
  const M3 = await assign(await mkEmp({ manager: D, director: D }), 'MANAGER');
  const E = await assign(await mkEmp({ manager: M2, director: D }), 'EMPLOYEE');
  const lr = await createLeave(db(), E, leaveInput(orgToday(new Date(Date.now() + 230 * 86_400_000))), null);
  await owner.$executeRawUnsafe(`UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'core-ops pg test: manager deactivated' WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, M2, founder);
  await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, M2);
  assert.equal(loadActorContext(M2, await loadActorData(app, M2)).ok, false, 'the deactivated manager cannot act');
  assert.equal(await status(decideLeave(db(), await ctxOf(HR), lr.id, 'APPROVE', null, null)), 403, 'HR cannot skip the manager stage');
  assert.equal(await status(decideLeave(db(), await ctxOf(M3), lr.id, 'APPROVE', null, null)), 404, 'not yet the reporting manager: outside its DIRECT_REPORTS scope, so not found');
  const adminCtx = await ctxOf(ADMIN);
  const moved = await updateReportingLine(app as unknown as EmployeeDb, { actorId: ADMIN, ipAddress: null, employeeId: E, patch: { reportingManagerId: M3 }, check: reportingTargetCheck(adminCtx) });
  assert.ok(moved.ok, JSON.stringify(moved));
  const decided = await decideLeave(db(), await ctxOf(M3), lr.id, 'APPROVE', null, null);
  assert.equal(decided.currentStage, 'HR');
  assert.equal(decided.status, 'PENDING', 'no automatic approval');
});
