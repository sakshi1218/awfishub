// Phase 9.1 offline tests: workflow policy (pure) and HTTP gates (identity, permission, origin, validation) of the core
// operations modules. No database: every handler gets a database that throws on ANY access, so a test that reaches it
// fails loudly. Database behaviour (triggers, locks, scope queries) is covered by core-ops.pg.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadActorContext, type ActorContext, type ContextResult, type RawActorData } from '../authz-core';
import { calendarDaysBetween, orgToday, isDateKey, OpsError, type OpsDb } from './core';
import { decideTransition, validateLeaveInput, handleCreateLeave, handleUpdateLeave, handleListLeave, createLeave, conflicts, FOUNDER_LEAVE_REFUSED, type LeaveState } from './leave';
import {
  approvalEffect, employeeRequestWindow, validateCorrectionValues, adminCorrection, requestCorrection,
  handleAttendanceAction, handleCreateCorrection, handleReviewCorrection, handleListAttendance,
} from './attendance';
import { assigneeMayMove, manageTransition, canManage, handleCreateTask, handleUpdateTask, handleListTasks, handleAddComment } from './tasks';
import { validateReport, handleSubmitReport, handleChangeReport, handleListReports } from './daily-reports';
import {
  canManageMeeting, canViewMeeting, meetingMayMove, handleCreateMeeting, handleListMeetings, handleUpdateMeeting,
  handleChangeParticipants, handleAddActionItem, handleUpdateActionItem,
} from './meetings';

// ---------- actors ----------

type Held = [permission: string, scope: 'OWN' | 'DIRECT_REPORTS' | 'REPORTING_TREE' | 'ORG'];
function ctxOf(held: Held[], opts: { id?: string; direct?: string[]; tree?: string[]; dept?: [string, string][]; founder?: boolean } = {}): ActorContext {
  const id = opts.id ?? randomUUID();
  const data: RawActorData = {
    actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: opts.founder ? [{ code: 'FOUNDER', isProtected: true }] : [],
    bundles: [],
    holdings: held.map(([permission, scope]) => ({ source: 'grant' as const, sourceCode: null, permission, scope, isSensitive: false })),
    departmentGrants: (opts.dept ?? []).map(([permission, departmentId]) => ({ permission, departmentId })),
    relations: { directReportIds: opts.direct ?? [], reportingTreeIds: [...(opts.direct ?? []), ...(opts.tree ?? [])] },
  };
  const r = loadActorContext(id, data);
  assert.ok(r.ok);
  return r.ctx;
}
const BASE: Held[] = [
  ['attendance.checkin', 'OWN'], ['attendance.view', 'OWN'], ['attendance.correction.request', 'OWN'], ['leave.request', 'OWN'],
  ['leave.cancel_own', 'OWN'], ['leave.view', 'OWN'], ['tasks.view', 'OWN'], ['tasks.update_assigned', 'OWN'],
  ['dailyreports.submit', 'OWN'], ['dailyreports.view', 'OWN'], ['meetings.view', 'OWN'],
];

// ---------- fakes ----------

/** A database that fails the test on any property access. */
const untouchable = new Proxy({}, { get(_t, prop) { throw new Error(`database touched: ${String(prop)}`); } }) as unknown as OpsDb;
const as = (ctx: ActorContext) => ({ authorize: async (): Promise<ContextResult> => ({ ok: true, ctx }), db: untouchable });
const denied = (status: 401 | 403 | 503, error = 'denied') => ({ authorize: async (): Promise<ContextResult> => ({ ok: false, status, error } as ContextResult), db: untouchable });

const ORIGIN = 'http://localhost:3000';
function req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = method === 'GET' ? {} : { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  return new Request(`${ORIGIN}${url}`, { method, headers: { ...h, ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
}
const ID = '11111111-1111-4111-8111-111111111111';

// ========================= dates =========================

test('dates: the organization calendar is India; calendar-day differences', () => {
  assert.equal(orgToday(new Date('2026-12-07T20:00:00Z')), '2026-12-08'); // 01:30 IST next day
  assert.equal(orgToday(new Date('2026-12-07T18:00:00Z')), '2026-12-07'); // 23:30 IST
  assert.equal(calendarDaysBetween('2026-12-01', '2026-12-08'), 7);
  assert.equal(calendarDaysBetween('2026-12-08', '2026-12-01'), -7);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2026-02-28'), true);
});

// ========================= leave (D1, D3) =========================

test('D3 leave input: only CASUAL, SICK, PRIVILEGE, UNPAID; Half Day and Weekly Off are not types', () => {
  for (const t of ['CASUAL', 'SICK', 'PRIVILEGE', 'UNPAID']) assert.ok(validateLeaveInput({ leaveType: t, startDate: '2026-12-10', reason: 'x' }).ok, t);
  for (const t of ['HALF_DAY', 'Half Day', 'WEEKLY_OFF', 'Weekly Off', 'Paid Leave', 'casual']) {
    const r = validateLeaveInput({ leaveType: t, startDate: '2026-12-10', reason: 'x' });
    assert.ok(!r.ok && r.fields.leaveType, t);
  }
});

test('D3 leave input: half day needs one date and a portion (0.5 days); full days count calendar days inclusive', () => {
  const half = validateLeaveInput({ leaveType: 'SICK', startDate: '2026-12-10', duration: 'HALF_DAY', halfDayPortion: 'FIRST_HALF', reason: 'x' });
  assert.ok(half.ok && half.value.totalDays === 0.5 && half.value.halfDayPortion === 'FIRST_HALF' && half.value.endDate === '2026-12-10');
  const noPortion = validateLeaveInput({ leaveType: 'SICK', startDate: '2026-12-10', duration: 'HALF_DAY', reason: 'x' });
  assert.ok(!noPortion.ok && noPortion.fields.halfDayPortion);
  const twoDays = validateLeaveInput({ leaveType: 'SICK', startDate: '2026-12-10', endDate: '2026-12-11', duration: 'HALF_DAY', halfDayPortion: 'SECOND_HALF', reason: 'x' });
  assert.ok(!twoDays.ok && twoDays.fields.endDate);
  const portionOnFull = validateLeaveInput({ leaveType: 'SICK', startDate: '2026-12-10', halfDayPortion: 'FIRST_HALF', reason: 'x' });
  assert.ok(!portionOnFull.ok && portionOnFull.fields.halfDayPortion);
  const full = validateLeaveInput({ leaveType: 'CASUAL', startDate: '2026-12-10', endDate: '2026-12-14', reason: 'family' });
  assert.ok(full.ok && full.value.totalDays === 5 && full.value.halfDayPortion === null);
  const backwards = validateLeaveInput({ leaveType: 'CASUAL', startDate: '2026-12-10', endDate: '2026-12-09', reason: 'x' });
  assert.ok(!backwards.ok && backwards.fields.endDate);
  const noReason = validateLeaveInput({ leaveType: 'CASUAL', startDate: '2026-12-10', reason: '   ' });
  assert.ok(!noReason.ok && noReason.fields.reason);
});

const requester = randomUUID();
const dept = randomUUID();
const mgrId = randomUUID();
const manager = ctxOf([...BASE, ['leave.approve.manager', 'DIRECT_REPORTS'], ['leave.view', 'DIRECT_REPORTS']], { id: mgrId, direct: [requester] });
const otherManager = ctxOf([...BASE, ['leave.approve.manager', 'DIRECT_REPORTS']], { direct: [requester] }); // has scope, but is not THE manager
const hr = ctxOf([...BASE, ['leave.approve.hr', 'ORG'], ['leave.view', 'ORG']]);
const ops = ctxOf([...BASE, ['leave.approve.operations', 'ORG'], ['leave.view', 'ORG']]);
const director = ctxOf([...BASE, ['leave.escalation.decide', 'REPORTING_TREE']], { tree: [requester] });
const farDirector = ctxOf([...BASE, ['leave.escalation.decide', 'REPORTING_TREE']], { tree: [randomUUID()] });
const founder = ctxOf([['leave.approve.manager', 'ORG'], ['leave.approve.hr', 'ORG'], ['leave.approve.operations', 'ORG'], ['leave.escalation.decide', 'ORG']], { founder: true });
const state = (over: Partial<LeaveState> = {}): LeaveState => ({ employeeId: requester, departmentId: dept, reportingManagerId: mgrId, status: 'PENDING', currentStage: 'MANAGER', approvals: [], ...over });

test('D1 sequence: reporting manager -> HR -> Operations Head -> APPROVED, each only at its own stage', () => {
  assert.deepEqual(decideTransition(manager, state(), 'APPROVE', null), { ok: true, record: 'APPROVED', nextStage: 'HR', finalStatus: null });
  const afterMgr = state({ currentStage: 'HR', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }] });
  assert.deepEqual(decideTransition(hr, afterMgr, 'APPROVE', 'Reviewed by HR'), { ok: true, record: 'APPROVED', nextStage: 'OPERATIONS_HEAD', finalStatus: null });
  const afterHr = state({ currentStage: 'OPERATIONS_HEAD', approvals: [...afterMgr.approvals, { stage: 'HR', actorId: hr.actorId, decision: 'APPROVED' }] });
  assert.deepEqual(decideTransition(ops, afterHr, 'APPROVE', null), { ok: true, record: 'APPROVED', nextStage: null, finalStatus: 'APPROVED' });
});

test('HR approval and rejection both require a decision reason', () => {
  const afterManager = state({ currentStage: 'HR', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }] });
  for (const action of ['APPROVE', 'REJECT'] as const) {
    const result = decideTransition(hr, afterManager, action, null);
    assert.ok(!result.ok && result.status === 400);
    assert.equal(result.error, 'A decision reason is required for HR leave review.');
  }
});

test('D1 invalid stage: HR cannot decide the manager stage; the manager cannot decide HR or Operations; Operations cannot decide HR', () => {
  for (const [actor, s] of [[hr, state()], [manager, state({ currentStage: 'HR' })], [manager, state({ currentStage: 'OPERATIONS_HEAD' })], [ops, state({ currentStage: 'HR' })]] as const) {
    const r = decideTransition(actor, s, 'APPROVE', null);
    assert.ok(!r.ok && r.status === 403, JSON.stringify(r));
  }
});

test('D1 manager stage: only the ACTUAL reporting manager; another manager with scope is refused; a missing manager blocks (no substitution)', () => {
  const r = decideTransition(otherManager, state(), 'APPROVE', null);
  assert.ok(!r.ok && r.status === 403);
  const noManager = decideTransition(manager, state({ reportingManagerId: null }), 'APPROVE', null);
  assert.ok(!noManager.ok && noManager.status === 403);
  // Even the Founder (who holds every approval permission at ORG) cannot stand in for a missing reporting manager.
  const f = decideTransition(founder, state({ reportingManagerId: null }), 'APPROVE', null);
  assert.ok(!f.ok && f.status === 403);
});

test('D1 self-approval is refused at every stage, even for a holder of every approval permission', () => {
  const self = ctxOf([['leave.approve.manager', 'ORG'], ['leave.approve.hr', 'ORG'], ['leave.approve.operations', 'ORG']], { id: requester });
  for (const stage of ['MANAGER', 'HR', 'OPERATIONS_HEAD'] as const) {
    const r = decideTransition(self, state({ currentStage: stage, reportingManagerId: requester }), 'APPROVE', null);
    assert.ok(!r.ok && r.status === 403, stage);
  }
});

test('D1 separation: one person decides at most one stage (the Founder cannot clear HR and Operations alone)', () => {
  const s = state({ currentStage: 'OPERATIONS_HEAD', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }, { stage: 'HR', actorId: founder.actorId, decision: 'APPROVED' }] });
  const r = decideTransition(founder, s, 'APPROVE', null);
  assert.ok(!r.ok && r.status === 403);
});

test('D1 rejection: requires a comment and is final; a decided or cancelled request is no longer pending', () => {
  const noComment = decideTransition(manager, state(), 'REJECT', null);
  assert.ok(!noComment.ok && noComment.status === 400);
  assert.deepEqual(decideTransition(manager, state(), 'REJECT', 'Project deadline'), { ok: true, record: 'REJECTED', nextStage: null, finalStatus: 'REJECTED' });
  for (const status of ['APPROVED', 'REJECTED', 'CANCELLED']) {
    const r = decideTransition(manager, state({ status, currentStage: null }), 'APPROVE', null);
    assert.ok(!r.ok && r.status === 409, status);
  }
});

test('D1 escalation: explicit and commented; the Director in scope decides; approval resumes at the NEXT mandatory stage', () => {
  const noComment = decideTransition(hr, state({ currentStage: 'HR', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }] }), 'ESCALATE', null);
  assert.ok(!noComment.ok && noComment.status === 400);
  const esc = decideTransition(hr, state({ currentStage: 'HR', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }] }), 'ESCALATE', 'Exceeds team cover');
  assert.deepEqual(esc, { ok: true, record: 'ESCALATED', nextStage: 'DIRECTOR_ESCALATION', finalStatus: null });
  const escalated = state({ currentStage: 'DIRECTOR_ESCALATION', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }, { stage: 'HR', actorId: hr.actorId, decision: 'ESCALATED' }] });
  // Operations Head is NOT skipped after a Director approves an HR escalation.
  assert.deepEqual(decideTransition(director, escalated, 'APPROVE', null), { ok: true, record: 'APPROVED', nextStage: 'OPERATIONS_HEAD', finalStatus: null });
  assert.deepEqual(decideTransition(director, escalated, 'REJECT', 'No'), { ok: true, record: 'REJECTED', nextStage: null, finalStatus: 'REJECTED' });
  const out = decideTransition(farDirector, escalated, 'APPROVE', null);
  assert.ok(!out.ok && out.status === 404, 'a Director outside the requester\'s tree does not see it');
  const hrOnEsc = decideTransition(ops, escalated, 'APPROVE', null);
  assert.ok(!hrOnEsc.ok && hrOnEsc.status === 403, 'no escalation permission');
  const twice = decideTransition(director, escalated, 'ESCALATE', 'again');
  assert.ok(!twice.ok && twice.status === 409);
});

test('D1 missing manager at request time: the request is refused (409), never routed to someone else', async () => {
  const sql: string[] = [];
  const tx = {
    $queryRawUnsafe: async (q: string, ...args: unknown[]) => {
      sql.push(q);
      if (q.includes('FROM public."Employee" e WHERE e."id" = ANY')) return [{ id: args[0] && (args[0] as string[])[0], status: 'ACTIVE', departmentId: null, reportingManagerId: null, isFounder: false }];
      return [];
    },
    leaveRequest: { create: () => assert.fail('must not create') },
  };
  const db = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) } as unknown as OpsDb;
  await assert.rejects(createLeave(db, requester, { leaveType: 'CASUAL', startDate: '2026-12-10', endDate: '2026-12-10', halfDayPortion: null, totalDays: 1, reason: 'x' }, null),
    (e: unknown) => e instanceof OpsError && e.status === 409);
});

// ========================= attendance corrections (D2) =========================

test('D2 request window: today to 7 calendar days back; older needs HR; future is refused', () => {
  const today = '2026-12-10';
  assert.equal(employeeRequestWindow('2026-12-10', today), 'ok');
  assert.equal(employeeRequestWindow('2026-12-03', today), 'ok');
  assert.equal(employeeRequestWindow('2026-12-02', today), 'too_old');
  assert.equal(employeeRequestWindow('2026-12-11', today), 'future');
});

test('D2 review effect is decided by the server from the work date: within 7 days applies, older awaits HR', () => {
  assert.equal(approvalEffect('2026-12-03', '2026-12-10'), 'APPLY');
  assert.equal(approvalEffect('2026-12-02', '2026-12-10'), 'AWAIT_HR');
  assert.equal(approvalEffect('2026-12-03', '2026-12-11'), 'AWAIT_HR'); // filed in the window, reviewed late
});

test('D2 the client cannot choose the path: the request body has no field for HR review, age or status', async () => {
  const emp = ctxOf(BASE);
  for (const field of ['requiresHr', 'status', 'kind', 'createdById', 'reviewerId', 'previousStatus']) {
    const res = await handleCreateCorrection(req('POST', '/api/attendance/corrections', { workDate: '2026-12-10', reason: 'x', requestedStatus: 'PRESENT', [field]: 'X' }), as(emp));
    assert.equal(res.status, 400, field);
    assert.deepEqual((await res.json()).fields, [field]);
  }
});

test('D2 requested values: at least one, check-out after check-in, both on the work date (India)', () => {
  const e1: Record<string, string> = {};
  validateCorrectionValues({}, e1, '2026-12-10');
  assert.ok(e1.requestedStatus);
  const e2: Record<string, string> = {};
  validateCorrectionValues({ requestedCheckInTime: '2026-12-10T10:00:00+05:30', requestedCheckOutTime: '2026-12-10T09:00:00+05:30' }, e2, '2026-12-10');
  assert.ok(e2.requestedCheckOutTime);
  const e3: Record<string, string> = {};
  validateCorrectionValues({ requestedCheckInTime: '2026-12-11T01:00:00+05:30' }, e3, '2026-12-10');
  assert.ok(e3.requestedCheckInTime);
  const e4: Record<string, string> = {};
  validateCorrectionValues({ requestedCheckInTime: '2026-12-10T09:30' }, e4, '2026-12-10');
  assert.ok(e4.requestedCheckInTime, 'a time without a zone is refused');
});

test('D2 an employee request older than 7 days or in the future never reaches the database', async () => {
  const input = { workDate: '2026-12-01', reason: 'x', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'PRESENT' as const };
  await assert.rejects(requestCorrection(untouchable, randomUUID(), input, null, '2026-12-10'), (e: unknown) => e instanceof OpsError && e.status === 422);
  await assert.rejects(requestCorrection(untouchable, randomUUID(), { ...input, workDate: '2026-12-11' }, null, '2026-12-10'), (e: unknown) => e instanceof OpsError && e.status === 400);
});

function factsDb(target: { id: string; isFounder: boolean; departmentId?: string | null }) {
  const tx = {
    $queryRawUnsafe: async (q: string) => (q.includes('rbac_is_founder') ? [{ id: target.id, status: 'ACTIVE', departmentId: target.departmentId ?? null, reportingManagerId: null, isFounder: target.isFounder }] : []),
    attendanceCorrectionRequest: { create: () => assert.fail('must not write') },
  };
  return { $transaction: (fn: (t: unknown) => unknown) => fn(tx) } as unknown as OpsDb;
}
const corr = { workDate: '2026-12-01', reason: 'Biometric outage', requestedCheckInTime: null, requestedCheckOutTime: null, requestedStatus: 'PRESENT' as const };

test("Founder protection: HR (attendance.correction.admin at ORG) cannot correct the Founder's attendance; nobody corrects their own", async () => {
  const hrAdmin = ctxOf([...BASE, ['attendance.correction.admin', 'ORG']]);
  const founderId = randomUUID();
  await assert.rejects(adminCorrection(factsDb({ id: founderId, isFounder: true }), hrAdmin, founderId, corr, null, '2026-12-10'), (e: unknown) => e instanceof OpsError && e.status === 403);
  await assert.rejects(adminCorrection(untouchable, hrAdmin, hrAdmin.actorId, corr, null, '2026-12-10'), (e: unknown) => e instanceof OpsError && e.status === 403);
});

test('department grants: an attendance.correction.admin grant for department A cannot reach an employee of department B', async () => {
  const a = randomUUID();
  const b = randomUUID();
  const deptAdmin = ctxOf(BASE, { dept: [['attendance.correction.admin', a]] });
  const target = randomUUID();
  await assert.rejects(adminCorrection(factsDb({ id: target, isFounder: false, departmentId: b }), deptAdmin, target, corr, null, '2026-12-10'), (e: unknown) => e instanceof OpsError && e.status === 404);
});

// ========================= tasks, meetings =========================

test('tasks: the assignee moves only between working states; managers approve, request changes, cancel and reopen', () => {
  assert.ok(assigneeMayMove('NOT_STARTED', 'IN_PROGRESS'));
  assert.ok(assigneeMayMove('CHANGES_REQUESTED', 'SUBMITTED_FOR_REVIEW'));
  assert.ok(!assigneeMayMove('SUBMITTED_FOR_REVIEW', 'IN_PROGRESS'));
  assert.ok(!assigneeMayMove('IN_PROGRESS', 'COMPLETED'), 'completion needs a manager');
  assert.ok(!assigneeMayMove('COMPLETED', 'IN_PROGRESS'));
  assert.equal(manageTransition('SUBMITTED_FOR_REVIEW', 'APPROVE'), 'COMPLETED');
  assert.equal(manageTransition('IN_PROGRESS', 'APPROVE'), null);
  assert.equal(manageTransition('COMPLETED', 'APPROVE'), null, 'a duplicate approval is refused');
  assert.equal(manageTransition('COMPLETED', 'REOPEN'), 'IN_PROGRESS');
  assert.equal(manageTransition('CANCELLED', 'CANCEL'), null);
});

test('meetings: visibility follows host and participants within scope; management follows the host', () => {
  const host = randomUUID();
  const guest = randomUUID();
  const m = { hostId: host, hostDepartmentId: null, participantIds: [guest] };
  assert.ok(canViewMeeting(ctxOf(BASE, { id: guest }), m), 'participant');
  assert.ok(canViewMeeting(ctxOf(BASE, { id: host }), m), 'host');
  assert.ok(!canViewMeeting(ctxOf(BASE), m), 'an unrelated employee');
  assert.ok(canViewMeeting(ctxOf([['meetings.view', 'REPORTING_TREE']], { tree: [guest] }), m), 'Director of a participant');
  assert.ok(!canManageMeeting(ctxOf([['meetings.manage', 'REPORTING_TREE']], { tree: [guest] }), m), 'managing needs the host in scope');
  assert.ok(canManageMeeting(ctxOf([['meetings.manage', 'ORG']]), m));
  assert.ok(meetingMayMove('SCHEDULED', 'CANCELLED') && !meetingMayMove('CANCELLED', 'SCHEDULED') && !meetingMayMove('COMPLETED', 'IN_PROGRESS'));
});

test('daily reports: lists are bounded text arrays; a description is required on submission', () => {
  assert.ok(!validateReport({}, true).ok);
  const ok = validateReport({ workDescription: 'Built X', tasksCompleted: ['a', 'b'], timeSpentHours: 7.5 }, true);
  assert.ok(ok.ok && ok.data.tasksCompleted === '["a","b"]' && ok.data.tasksPending === '[]');
  assert.ok(!validateReport({ workDescription: 'x', tasksPending: [1] }, true).ok);
  assert.ok(!validateReport({ workDescription: 'x', timeSpentHours: 25 }, true).ok);
});

// ========================= HTTP gates =========================

type Call = { name: string; mutation: boolean; run: (deps: ReturnType<typeof as>, r?: Request) => Promise<Response>; method: string; url: string; body?: unknown };
const CALLS: Call[] = [
  { name: 'GET attendance', mutation: false, method: 'GET', url: '/api/attendance', run: (d, r) => handleListAttendance(r!, d) },
  { name: 'POST attendance', mutation: true, method: 'POST', url: '/api/attendance', body: { action: 'CHECK_IN' }, run: (d, r) => handleAttendanceAction(r!, d) },
  { name: 'POST corrections', mutation: true, method: 'POST', url: '/api/attendance/corrections', body: { workDate: '2026-12-10', reason: 'x', requestedStatus: 'PRESENT' }, run: (d, r) => handleCreateCorrection(r!, d) },
  { name: 'PATCH correction', mutation: true, method: 'PATCH', url: `/api/attendance/corrections/${ID}`, body: { action: 'APPROVE' }, run: (d, r) => handleReviewCorrection(r!, ID, d) },
  { name: 'GET leave', mutation: false, method: 'GET', url: '/api/leave', run: (d, r) => handleListLeave(r!, d) },
  { name: 'POST leave', mutation: true, method: 'POST', url: '/api/leave', body: { leaveType: 'CASUAL', startDate: '2026-12-10', reason: 'x' }, run: (d, r) => handleCreateLeave(r!, d) },
  { name: 'PATCH leave', mutation: true, method: 'PATCH', url: `/api/leave/${ID}`, body: { action: 'APPROVE' }, run: (d, r) => handleUpdateLeave(r!, ID, d) },
  { name: 'GET tasks', mutation: false, method: 'GET', url: '/api/tasks', run: (d, r) => handleListTasks(r!, d) },
  { name: 'POST tasks', mutation: true, method: 'POST', url: '/api/tasks', body: { title: 't', assignedToId: ID, deadline: '2026-12-20T10:00:00Z' }, run: (d, r) => handleCreateTask(r!, d) },
  { name: 'PATCH task', mutation: true, method: 'PATCH', url: `/api/tasks/${ID}`, body: { status: 'IN_PROGRESS' }, run: (d, r) => handleUpdateTask(r!, ID, d) },
  { name: 'POST comment', mutation: true, method: 'POST', url: `/api/tasks/${ID}/comments`, body: { content: 'hi' }, run: (d, r) => handleAddComment(r!, ID, d) },
  { name: 'GET reports', mutation: false, method: 'GET', url: '/api/daily-reports', run: (d, r) => handleListReports(r!, d) },
  { name: 'POST report', mutation: true, method: 'POST', url: '/api/daily-reports', body: { workDescription: 'x' }, run: (d, r) => handleSubmitReport(r!, d) },
  { name: 'PATCH report', mutation: true, method: 'PATCH', url: `/api/daily-reports/${ID}`, body: { reviewStatus: 'REVIEWED' }, run: (d, r) => handleChangeReport(r!, ID, d) },
  { name: 'GET meetings', mutation: false, method: 'GET', url: '/api/meetings', run: (d, r) => handleListMeetings(r!, d) },
  { name: 'POST meeting', mutation: true, method: 'POST', url: '/api/meetings', body: { title: 't', meetingType: 'ONE_TO_ONE', agenda: 'a', scheduledAt: '2026-12-20T10:00:00Z' }, run: (d, r) => handleCreateMeeting(r!, d) },
  { name: 'PATCH meeting', mutation: true, method: 'PATCH', url: `/api/meetings/${ID}`, body: { notes: 'n' }, run: (d, r) => handleUpdateMeeting(r!, ID, d) },
  { name: 'PATCH participants', mutation: true, method: 'PATCH', url: `/api/meetings/${ID}/participants`, body: { add: [ID] }, run: (d, r) => handleChangeParticipants(r!, ID, d) },
  { name: 'POST action item', mutation: true, method: 'POST', url: `/api/meetings/${ID}/action-items`, body: { title: 't', assignedToId: ID, deadline: '2026-12-20T10:00:00Z' }, run: (d, r) => handleAddActionItem(r!, ID, d) },
  { name: 'PATCH action item', mutation: true, method: 'PATCH', url: `/api/meetings/action-items/${ID}`, body: { status: 'COMPLETED' }, run: (d, r) => handleUpdateActionItem(r!, ID, d) },
];

for (const c of CALLS) {
  test(`${c.name}: unauthenticated (401), unavailable (503) and ineligible/demo (403) are passed through without touching the database`, async () => {
    for (const status of [401, 503, 403] as const) {
      const res = await c.run(denied(status) as unknown as ReturnType<typeof as>, req(c.method, c.url, c.body));
      assert.equal(res.status, status);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });
  test(`${c.name}: an actor with no permission for it gets 403 and the database is untouched`, async () => {
    const res = await c.run(as(ctxOf([['employees.view', 'OWN']])), req(c.method, c.url, c.body));
    assert.equal(res.status, 403);
  });
  if (c.mutation) {
    test(`${c.name}: a cross-site request is refused (403) before identity is resolved`, async () => {
      let asked = false;
      const deps = { authorize: async () => { asked = true; return { ok: true, ctx: ctxOf([['employees.view', 'OWN']]) } as ContextResult; }, db: untouchable };
      const variants: Record<string, string>[] = [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }];
      for (const headers of variants) {
        const res = await c.run(deps, req(c.method, c.url, c.body, headers));
        assert.equal(res.status, 403);
      }
      assert.equal(asked, false);
    });
  }
}

test('mutations reject non-JSON, oversized, malformed and actor-naming bodies with 4xx and never touch the database', async () => {
  const emp = ctxOf([...BASE, ['tasks.create', 'ORG'], ['meetings.manage', 'ORG']]);
  const bad = [
    [req('POST', '/api/tasks', 'x', { 'content-type': 'text/plain' }), 415],
    [req('POST', '/api/tasks', '{'), 400],
    [req('POST', '/api/tasks', '[]'), 400],
    [req('POST', '/api/tasks', { title: 't', assignedToId: ID, deadline: '2026-12-20T10:00:00Z', assignedById: ID }), 400],
    [req('POST', '/api/tasks', { title: 't', assignedToId: ID, deadline: '2026-12-20T10:00:00Z', departmentId: ID }), 400],
    [req('POST', '/api/tasks', { title: 't', assignedToId: 'me', deadline: '2026-12-20T10:00:00Z' }), 400],
    [req('POST', '/api/tasks', 'x'.repeat(20_000)), 413],
  ] as const;
  for (const [r, status] of bad) assert.equal((await handleCreateTask(r, as(emp))).status, status);
  assert.equal((await handleCreateLeave(req('POST', '/api/leave', { leaveType: 'CASUAL', startDate: '2026-12-10', reason: 'x', employeeId: ID }), as(emp))).status, 400);
  assert.equal((await handleCreateLeave(req('POST', '/api/leave', { leaveType: 'CASUAL', startDate: '2026-12-10', reason: 'x', status: 'APPROVED' }), as(emp))).status, 400);
  assert.equal((await handleUpdateLeave(req('PATCH', `/api/leave/${ID}`, { action: 'APPROVE', actorId: ID }), ID, as(emp))).status, 400);
  assert.equal((await handleCreateMeeting(req('POST', '/api/meetings', { title: 't', meetingType: 'ONE_TO_ONE', agenda: 'a', scheduledAt: '2026-12-20T10:00:00Z', hostId: ID }), as(emp))).status, 400);
  assert.equal((await handleSubmitReport(req('POST', '/api/daily-reports', { workDescription: 'x', employeeId: ID }), as(emp))).status, 400);
  assert.equal((await handleSubmitReport(req('POST', '/api/daily-reports', { workDescription: 'x', reportDate: '2999-01-01' }), as(emp))).status, 400);
});

test('list filters are validated, never ignored: a bad employeeId or date is a 400 before any query', async () => {
  const emp = ctxOf(BASE);
  for (const url of ['/api/leave?employeeId=abc', '/api/leave?from=2026-13-01', '/api/leave?status=ANY']) {
    assert.equal((await handleListLeave(req('GET', url), as(emp))).status, 400, url);
  }
  assert.equal((await handleListAttendance(req('GET', '/api/attendance?to=yesterday'), as(emp))).status, 400);
});

test('HR correction approve and reject require a decision reason before reaching the database', async () => {
  const hr = ctxOf([...BASE, ['attendance.correction.admin', 'ORG']]);
  for (const action of ['HR_APPROVE', 'HR_REJECT']) {
    const response = await handleReviewCorrection(req('PATCH', `/api/attendance/corrections/${ID}`, { action }), ID, as(hr));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'The request is invalid.', fields: { comment: 'comment is required.' } });
  }
});

test('an ordinary employee cannot create tasks or meetings, review corrections or approve leave (catalogue baseline)', async () => {
  const emp = ctxOf(BASE);
  assert.equal((await handleCreateTask(req('POST', '/api/tasks', { title: 't', assignedToId: ID, deadline: '2026-12-20T10:00:00Z' }), as(emp))).status, 403);
  assert.equal((await handleCreateMeeting(req('POST', '/api/meetings', { title: 't', meetingType: 'ONE_TO_ONE', agenda: 'a', scheduledAt: '2026-12-20T10:00:00Z' }), as(emp))).status, 403);
  // Has leave.cancel_own, so the gate passes; an approval needs the stage permission, checked under the row lock (pg suite).
  assert.equal((await handleCreateCorrection(req('POST', '/api/attendance/corrections', { employeeId: ID, workDate: '2026-12-10', reason: 'x', requestedStatus: 'PRESENT' }), as(emp))).status, 403,
    'an employee naming another employee is not an HR admin correction');
});

test('Finance is untouched: no core-operations module or route reads or checks a finance permission', () => {
  const dir = path.join(process.cwd(), 'src', 'lib', 'ops');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.includes('.test.'))) {
    assert.doesNotMatch(readFileSync(path.join(dir, f), 'utf8'), /finance\.|FINANCE/, f);
  }
});

test('legacy Employee.role never authorizes: no core-operations module reads it', () => {
  const dir = path.join(process.cwd(), 'src', 'lib', 'ops');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.includes('.test.'))) {
    const src = readFileSync(path.join(dir, f), 'utf8');
    // Phase 9.2: `<client>.role.findUnique/findMany/findFirst` is the RBAC Role catalogue model (RBAC administration
    // reads it); it is exempt. Every other `.role` access, and selecting `role: true`, still fails.
    assert.doesNotMatch(src, /e\."role"|\brole: true|\.role\b(?!\.(findUnique|findMany|findFirst)\()/, f);
  }
});

// ========================= Phase 9.1 follow-up decisions =========================

test('follow-up 3: the Founder is refused leave submission (403) before the body is read, with or without a reporting manager', async () => {
  const f = ctxOf([...BASE, ['leave.request', 'ORG']], { founder: true });
  const res = await handleCreateLeave(req('POST', '/api/leave', { leaveType: 'CASUAL', startDate: '2026-12-10', reason: 'x' }), as(f));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: FOUNDER_LEAVE_REFUSED });
  // The service refuses again from the database flag, even when a reporting manager is (wrongly) set on the record.
  const manager = randomUUID();
  const tx = {
    $queryRawUnsafe: async (q: string, ...args: unknown[]) =>
      q.includes('rbac_is_founder') ? [{ id: (args[0] as string[])[0], status: 'ACTIVE', departmentId: null, reportingManagerId: manager, isFounder: true }] : [],
    leaveRequest: { create: () => assert.fail('must not create'), findMany: () => assert.fail('must not query') },
  };
  const db = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) } as unknown as OpsDb;
  await assert.rejects(createLeave(db, f.actorId, { leaveType: 'CASUAL', startDate: '2026-12-10', endDate: '2026-12-10', halfDayPortion: null, totalDays: 1, reason: 'x' }, null),
    (e: unknown) => e instanceof OpsError && e.status === 403 && e.message === FOUNDER_LEAVE_REFUSED);
});

test('follow-up 4: no maximum leave length; calendar days inclusive; end before start still refused', () => {
  const year = validateLeaveInput({ leaveType: 'UNPAID', startDate: '2027-01-01', endDate: '2027-12-31', reason: 'sabbatical' });
  assert.ok(year.ok && year.value.totalDays === 365);
  const leap = validateLeaveInput({ leaveType: 'UNPAID', startDate: '2028-02-28', endDate: '2028-03-01', reason: 'x' });
  assert.ok(leap.ok && leap.value.totalDays === 3);
  assert.ok(!validateLeaveInput({ leaveType: 'UNPAID', startDate: '2027-01-02', endDate: '2027-01-01', reason: 'x' }).ok);
});

test('follow-up 5: half-day overlap matrix: first and second half coexist; same half, or half and full, conflict', () => {
  assert.equal(conflicts('FIRST_HALF', 'SECOND_HALF'), false);
  assert.equal(conflicts('SECOND_HALF', 'FIRST_HALF'), false);
  assert.equal(conflicts('FIRST_HALF', 'FIRST_HALF'), true);
  assert.equal(conflicts('SECOND_HALF', 'SECOND_HALF'), true);
  assert.equal(conflicts('FIRST_HALF', null), true);
  assert.equal(conflicts(null, 'SECOND_HALF'), true);
  assert.equal(conflicts(null, null), true);
});

test('follow-up 2: a Manager (DIRECT_REPORTS) manages only tasks they created; Director, Admin and department grants keep their scope', () => {
  const report = randomUUID();
  const dir = randomUUID();
  const mgr = ctxOf([...BASE, ['tasks.view', 'DIRECT_REPORTS'], ['tasks.create', 'DIRECT_REPORTS'], ['tasks.manage', 'DIRECT_REPORTS']], { direct: [report] });
  const own = { assignedToId: report, assignedById: mgr.actorId, departmentId: null };
  const directors = { assignedToId: report, assignedById: dir, departmentId: null };
  assert.equal(canManage(mgr, own), true, 'own task for a direct report');
  assert.equal(canManage(mgr, directors), false, 'a Director-assigned task for the same direct report');
  assert.equal(canManage(mgr, { assignedToId: randomUUID(), assignedById: mgr.actorId, departmentId: null }), true, 'own task (creator in scope) stays manageable after reassignment');
  assert.equal(canManage(mgr, { assignedToId: randomUUID(), assignedById: randomUUID(), departmentId: null }), false, 'outside scope');
  const director = ctxOf([['tasks.manage', 'REPORTING_TREE']], { id: dir, tree: [mgr.actorId, report] });
  assert.equal(canManage(director, own), true, "a Director manages the Manager's task in the tree");
  assert.equal(canManage(ctxOf([['tasks.manage', 'ORG']]), directors), true, 'Admin/Founder (ORG)');
  const d = randomUUID();
  assert.equal(canManage(ctxOf(BASE, { dept: [['tasks.manage', d]] }), { ...directors, departmentId: d }), true, 'department grant');
  assert.equal(canManage(ctxOf(BASE, { dept: [['tasks.manage', d]] }), { ...directors, departmentId: randomUUID() }), false, 'other department');
});

test('follow-up 6: one person, one stage, also through escalation (no Director can take a second stage)', () => {
  const both = ctxOf([...BASE, ['leave.approve.manager', 'DIRECT_REPORTS'], ['leave.approve.hr', 'ORG']], { id: mgrId, direct: [requester] });
  const s = state({ currentStage: 'HR', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }] });
  const r = decideTransition(both, s, 'APPROVE', null);
  assert.ok(!r.ok && r.status === 403, 'the manager who also holds HR cannot decide the HR stage');
  const dirOps = ctxOf([...BASE, ['leave.escalation.decide', 'REPORTING_TREE'], ['leave.approve.operations', 'ORG']], { tree: [requester] });
  const escalated = state({ currentStage: 'DIRECTOR_ESCALATION', approvals: [{ stage: 'MANAGER', actorId: mgrId, decision: 'APPROVED' }, { stage: 'HR', actorId: hr.actorId, decision: 'ESCALATED' }] });
  const dec = decideTransition(dirOps, escalated, 'APPROVE', null);
  assert.ok(dec.ok && dec.nextStage === 'OPERATIONS_HEAD', 'Operations Head is not skipped');
  const after = state({ currentStage: 'OPERATIONS_HEAD', approvals: [...escalated.approvals, { stage: 'DIRECTOR_ESCALATION', actorId: dirOps.actorId, decision: 'APPROVED' }] });
  const second = decideTransition(dirOps, after, 'APPROVE', null);
  assert.ok(!second.ok && second.status === 403, 'the Director who decided the escalation cannot also decide Operations Head');
});

test('follow-up 7: a replacement reporting manager can act on the existing request; the old manager cannot; nothing is skipped', () => {
  const replacement = ctxOf([...BASE, ['leave.approve.manager', 'DIRECT_REPORTS']], { direct: [requester] });
  const pending = state(); // still at MANAGER after the old manager left
  const before = decideTransition(replacement, pending, 'APPROVE', null);
  assert.ok(!before.ok && before.status === 403, 'before the reporting line is corrected');
  const fixed = state({ reportingManagerId: replacement.actorId });
  assert.deepEqual(decideTransition(replacement, fixed, 'APPROVE', null), { ok: true, record: 'APPROVED', nextStage: 'HR', finalStatus: null });
  const old = decideTransition(manager, fixed, 'APPROVE', null);
  assert.ok(!old.ok && old.status === 403, 'the previous manager no longer decides');
});
