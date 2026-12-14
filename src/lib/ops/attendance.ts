// Phase 9.1: attendance and attendance corrections (approved decision D2).
//
//   Check-in / check-out: the actor's own record for today's India calendar date (attendance.checkin). No geolocation,
//   biometrics, shifts or payroll. There is NO generic attendance update: records change only by check-in/out and by an
//   applied correction, both audited.
//   Employee correction requests: own records, work date within the previous 7 calendar days (the database guard
//   rbac_attendance_correction_guard refuses anything older, so an employee cannot file older requests).
//   Review: a holder of attendance.correction.review whose scope reaches the employee (catalogue: the reporting manager
//   for direct reports, a Director for the reporting tree). The server computes the work date's age at review time:
//     - 7 calendar days or less: the manager's approval applies the correction;
//     - older than 7 days: the manager's approval moves the request to ESCALATED (awaiting HR); HR (attendance.correction.admin
//       over the employee) then approves (applies) or rejects. HR does not hold attendance.correction.review in the approved
//       catalogue, so HR's decision is recorded in escalatedToId/escalatedAt and the audit log, never as reviewerId.
//   HR administrative corrections (attendance.correction.admin): any past date, a reason, applied at once and audited;
//   never one's own record; only the Founder may change the Founder's attendance.
//   The original values are captured when the request is created (immutable in the database); a correction is applied only
//   if the attendance still matches them (otherwise 409: the record changed meanwhile and the request must be redone).
import type { NextResponse } from 'next/server';
import { andWhere, canAccessRecord, scopeWhere, type ActorContext } from '../authz-core';
import { notify } from './notifications';
import {
  audit, calendarDaysBetween, canSee, clientIp, dateKeyField, employeeFacts, fail, failure, gate, invalid, isUuid, json, lockRow,
  oneOf, OpsError, orgToday, pageOf, queryFilters, readBody, text, timestamp, uuidField,
  type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';

export const ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const CORRECTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ESCALATED', 'APPLIED'] as const;
export const EMPLOYEE_WINDOW_DAYS = 7;
export const CORRECTION_LIMITS = { reason: 1000, comment: 1000, notes: 500 } as const;

// ===================================== pure policy =====================================

/** Age of a work date in calendar days at `today` (both India dates). */
export const ageInDays = (workDate: string, today: string) => calendarDaysBetween(workDate, today);

/** Where an employee may file a correction: not in the future, not older than the 7-day window. */
export function employeeRequestWindow(workDate: string, today: string): 'ok' | 'future' | 'too_old' {
  const age = ageInDays(workDate, today);
  if (age < 0) return 'future';
  return age > EMPLOYEE_WINDOW_DAYS ? 'too_old' : 'ok';
}

/** What a reviewer's approval does, decided by the server from the work date's age at review time. */
export function approvalEffect(workDate: string, today: string): 'APPLY' | 'AWAIT_HR' {
  return ageInDays(workDate, today) > EMPLOYEE_WINDOW_DAYS ? 'AWAIT_HR' : 'APPLY';
}

export type CorrectionValues = { requestedCheckInTime: Date | null; requestedCheckOutTime: Date | null; requestedStatus: AttendanceStatus | null };

/** Requested values: at least one; check-out after check-in; both times on the work date's India calendar day. */
export function validateCorrectionValues(body: Record<string, unknown>, e: Errors, workDate: string | undefined): CorrectionValues {
  const inT = timestamp(e, body, 'requestedCheckInTime') ?? null;
  const outT = timestamp(e, body, 'requestedCheckOutTime') ?? null;
  const status = oneOf(e, body, 'requestedStatus', ATTENDANCE_STATUSES) ?? null;
  if (!inT && !outT && !status && !e.requestedCheckInTime && !e.requestedCheckOutTime && !e.requestedStatus) {
    e.requestedStatus = 'Provide at least one of requestedCheckInTime, requestedCheckOutTime, requestedStatus.';
  }
  if (inT && outT && outT <= inT) e.requestedCheckOutTime = 'requestedCheckOutTime must be after requestedCheckInTime.';
  if (workDate) {
    if (inT && orgToday(inT) !== workDate) e.requestedCheckInTime = 'requestedCheckInTime must fall on the work date (India time).';
    if (outT && orgToday(outT) !== workDate) e.requestedCheckOutTime = 'requestedCheckOutTime must fall on the work date (India time).';
  }
  return { requestedCheckInTime: inT, requestedCheckOutTime: outT, requestedStatus: status };
}

export const workHours = (inT: Date | null, outT: Date | null) => (inT && outT && outT > inT ? Math.round(((outT.getTime() - inT.getTime()) / 3_600_000) * 100) / 100 : null);

// ===================================== persistence =====================================

type AttendanceRow = { id: string; checkInTime: Date | null; checkOutTime: Date | null; status: string };

async function lockAttendance(tx: OpsTx, employeeId: string, date: string): Promise<AttendanceRow | null> {
  const rows = await tx.$queryRawUnsafe<AttendanceRow[]>(
    `SELECT "id"::text AS id, "checkInTime", "checkOutTime", "status" FROM public."Attendance" WHERE "employeeId" = $1::uuid AND "date" = $2 FOR UPDATE`,
    employeeId, date);
  return rows[0] ?? null;
}

const ATT_SELECT = { id: true, employeeId: true, date: true, checkInTime: true, checkOutTime: true, status: true, workHours: true, notes: true, location: true, createdAt: true, updatedAt: true, employee: { select: { id: true, employeeId: true, name: true, departmentId: true } } } as const;

export async function checkIn(db: OpsDb, actorId: string, notes: string | null, ip: string | null, now = new Date()) {
  const date = orgToday(now);
  return db.$transaction(async (tx) => {
    const existing = await lockAttendance(tx, actorId, date);
    if (existing) throw new OpsError(409, 'You have already checked in today.');
    const row = await tx.attendance.create({ data: { employeeId: actorId, date, checkInTime: now, status: 'PRESENT', workHours: null, notes }, select: ATT_SELECT });
    await audit(tx, actorId, 'ATTENDANCE_CHECK_IN', 'Attendance', row.id, { date }, ip);
    return row;
  });
}

export async function checkOut(db: OpsDb, actorId: string, ip: string | null, now = new Date()) {
  const date = orgToday(now);
  return db.$transaction(async (tx) => {
    const row = await lockAttendance(tx, actorId, date);
    if (!row || !row.checkInTime) throw new OpsError(409, 'You have not checked in today.');
    if (row.checkOutTime) throw new OpsError(409, 'You have already checked out today.');
    const updated = await tx.attendance.update({ where: { id: row.id }, data: { checkOutTime: now, workHours: workHours(row.checkInTime, now) }, select: ATT_SELECT });
    await audit(tx, actorId, 'ATTENDANCE_CHECK_OUT', 'Attendance', row.id, { date }, ip);
    return updated;
  });
}

const CORR_SELECT = {
  id: true, employeeId: true, attendanceId: true, workDate: true, kind: true, createdById: true, reason: true,
  requestedCheckInTime: true, requestedCheckOutTime: true, requestedStatus: true,
  previousCheckInTime: true, previousCheckOutTime: true, previousStatus: true,
  status: true, reviewerId: true, reviewedAt: true, reviewComment: true, escalatedAt: true, escalatedToId: true, appliedAt: true,
  createdAt: true, updatedAt: true, employee: { select: { id: true, employeeId: true, name: true, departmentId: true } },
} as const;

type CorrectionRow = { id: string; employeeId: string; workDate: string; status: string; kind: string } & CorrectionValues & {
  previousCheckInTime: Date | null; previousCheckOutTime: Date | null; previousStatus: string | null;
};

/** Applies a correction: the attendance must still equal the captured original values. */
async function apply(tx: OpsTx, c: CorrectionRow): Promise<string> {
  const current = await lockAttendance(tx, c.employeeId, c.workDate);
  const same = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
  const unchanged = current
    ? same(current.checkInTime, c.previousCheckInTime) && same(current.checkOutTime, c.previousCheckOutTime) && current.status === c.previousStatus
    : c.previousCheckInTime === null && c.previousCheckOutTime === null && c.previousStatus === null;
  if (!unchanged) throw new OpsError(409, 'The attendance record changed after this correction was requested. Reject it and file a new request.');
  const inT = c.requestedCheckInTime ?? current?.checkInTime ?? null;
  const outT = c.requestedCheckOutTime ?? current?.checkOutTime ?? null;
  if (inT && outT && outT <= inT) throw new OpsError(422, 'The corrected check-out would not be after the check-in.');
  const status = c.requestedStatus ?? current?.status ?? 'PRESENT';
  if (current) {
    await tx.attendance.update({ where: { id: current.id }, data: { checkInTime: inT, checkOutTime: outT, status, workHours: workHours(inT, outT) } });
    return current.id;
  }
  const created = await tx.attendance.create({ data: { employeeId: c.employeeId, date: c.workDate, checkInTime: inT, checkOutTime: outT, status, workHours: workHours(inT, outT) }, select: { id: true } });
  return created.id;
}

async function snapshot(tx: OpsTx, employeeId: string, workDate: string) {
  const cur = await lockAttendance(tx, employeeId, workDate);
  return { attendanceId: cur?.id ?? null, previousCheckInTime: cur?.checkInTime ?? null, previousCheckOutTime: cur?.checkOutTime ?? null, previousStatus: cur?.status ?? null };
}

export type CorrectionInput = { workDate: string; reason: string } & CorrectionValues;

export async function requestCorrection(db: OpsDb, actorId: string, input: CorrectionInput, ip: string | null, today = orgToday()) {
  const window = employeeRequestWindow(input.workDate, today);
  if (window === 'future') throw new OpsError(400, 'Corrections cannot be requested for a future date.', { workDate: 'workDate is in the future.' });
  if (window === 'too_old') {
    throw new OpsError(422, `Employees can request corrections only for the previous ${EMPLOYEE_WINDOW_DAYS} calendar days. Older records are corrected by HR.`, { workDate: 'Outside the 7-day request window.' });
  }
  return db.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext($1))`, `acr:${actorId}:${input.workDate}`);
    const open = await tx.attendanceCorrectionRequest.findFirst({ where: { employeeId: actorId, workDate: input.workDate, status: { in: ['PENDING', 'ESCALATED'] } }, select: { id: true } });
    if (open) throw new OpsError(409, 'A correction for this date is already awaiting review.');
    const snap = await snapshot(tx, actorId, input.workDate);
    const row = await tx.attendanceCorrectionRequest.create({
      data: { employeeId: actorId, workDate: input.workDate, kind: 'EMPLOYEE_REQUEST', createdById: actorId, reason: input.reason,
        requestedCheckInTime: input.requestedCheckInTime, requestedCheckOutTime: input.requestedCheckOutTime, requestedStatus: input.requestedStatus, ...snap },
      select: CORR_SELECT,
    });
    await audit(tx, actorId, 'ATTENDANCE_CORRECTION_REQUEST', 'AttendanceCorrection', row.id, { workDate: input.workDate }, ip);
    return row;
  });
}

/** HR administrative correction of another employee's attendance: created and applied in one transaction. */
export async function adminCorrection(db: OpsDb, ctx: ActorContext, employeeId: string, input: CorrectionInput, ip: string | null, today = orgToday()) {
  if (employeeId === ctx.actorId) throw new OpsError(403, 'You cannot correct your own attendance administratively.');
  if (ageInDays(input.workDate, today) < 0) throw new OpsError(400, 'Attendance cannot be corrected for a future date.', { workDate: 'workDate is in the future.' });
  return db.$transaction(async (tx) => {
    const target = (await employeeFacts(tx, [employeeId])).get(employeeId);
    if (!target) throw new OpsError(404, 'Employee not found.');
    const decision = canAccessRecord(ctx, 'attendance.correction.admin', { employeeIds: [target.id], departmentIds: target.departmentId ? [target.departmentId] : [], isFounderRecord: target.isFounder }, 'write');
    if (decision === 'not_found') throw new OpsError(404, 'Employee not found.');
    if (decision !== 'allow') throw new OpsError(403, target.isFounder ? "Only the Founder can change the Founder's attendance." : 'You do not have permission to perform this action.');
    await tx.$queryRawUnsafe(`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext($1))`, `acr:${employeeId}:${input.workDate}`);
    const snap = await snapshot(tx, employeeId, input.workDate);
    const created = await tx.attendanceCorrectionRequest.create({
      data: { employeeId, workDate: input.workDate, kind: 'HR_ADMIN_CORRECTION', createdById: ctx.actorId, reason: input.reason,
        requestedCheckInTime: input.requestedCheckInTime, requestedCheckOutTime: input.requestedCheckOutTime, requestedStatus: input.requestedStatus, ...snap },
      select: { id: true },
    });
    const c = await tx.attendanceCorrectionRequest.findUniqueOrThrow({ where: { id: created.id }, select: CORR_SELECT });
    const attendanceId = await apply(tx, c as CorrectionRow);
    await tx.attendanceCorrectionRequest.update({ where: { id: created.id }, data: { status: 'APPLIED', appliedAt: new Date(), attendanceId } });
    await audit(tx, ctx.actorId, 'ATTENDANCE_ADMIN_CORRECTION', 'AttendanceCorrection', created.id, {
      employeeId, workDate: input.workDate, attendanceId, reason: input.reason,
      before: { checkInTime: snap.previousCheckInTime, checkOutTime: snap.previousCheckOutTime, status: snap.previousStatus },
      after: { checkInTime: input.requestedCheckInTime, checkOutTime: input.requestedCheckOutTime, status: input.requestedStatus },
    }, ip);
    return tx.attendanceCorrectionRequest.findUniqueOrThrow({ where: { id: created.id }, select: CORR_SELECT });
  });
}

export type ReviewAction = 'APPROVE' | 'REJECT' | 'HR_APPROVE' | 'HR_REJECT';

export async function reviewCorrection(db: OpsDb, ctx: ActorContext, id: string, action: ReviewAction, comment: string | null, ip: string | null, today = orgToday()) {
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'AttendanceCorrectionRequest', id))) throw new OpsError(404, 'Not found.');
    const c = (await tx.attendanceCorrectionRequest.findUniqueOrThrow({ where: { id }, select: CORR_SELECT })) as CorrectionRow & { employee: { departmentId: string | null } };
    if (c.employeeId === ctx.actorId) throw new OpsError(403, 'You cannot review your own attendance correction.');
    const hrStep = action === 'HR_APPROVE' || action === 'HR_REJECT';
    const permission = hrStep ? 'attendance.correction.admin' : 'attendance.correction.review';
    if (!canSee(ctx, permission, [c.employeeId], [c.employee.departmentId])) {
      const holds = ctx.holdings.has(permission) || ctx.departmentGrants.has(permission);
      throw new OpsError(holds ? 404 : 403, holds ? 'Not found.' : 'You do not have permission to perform this action.');
    }
    const now = new Date();
    if (!hrStep) {
      if (c.kind !== 'EMPLOYEE_REQUEST' || c.status !== 'PENDING') throw new OpsError(409, 'This correction is not awaiting review.');
      if (action === 'REJECT') {
        if (!comment) throw new OpsError(400, 'A comment is required to reject.', { comment: 'Required.' });
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'REJECTED', reviewerId: ctx.actorId, reviewedAt: now, reviewComment: comment } });
        await audit(tx, ctx.actorId, 'ATTENDANCE_CORRECTION_REJECT', 'AttendanceCorrection', id, { workDate: c.workDate, comment }, ip);
      } else if (approvalEffect(c.workDate, today) === 'AWAIT_HR') {
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'ESCALATED', reviewerId: ctx.actorId, reviewedAt: now, reviewComment: comment, escalatedAt: now } });
        await audit(tx, ctx.actorId, 'ATTENDANCE_CORRECTION_MANAGER_APPROVE', 'AttendanceCorrection', id, { workDate: c.workDate, comment, next: 'HR_REVIEW', ageDays: ageInDays(c.workDate, today) }, ip);
      } else {
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'APPROVED', reviewerId: ctx.actorId, reviewedAt: now, reviewComment: comment } });
        const attendanceId = await apply(tx, c);
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'APPLIED', appliedAt: now, attendanceId } });
        await audit(tx, ctx.actorId, 'ATTENDANCE_CORRECTION_APPLY', 'AttendanceCorrection', id, correctionChange(c, attendanceId, comment), ip);
      }
    } else {
      if (c.status !== 'ESCALATED') throw new OpsError(409, 'This correction is not awaiting HR review.');
      if (!comment) throw new OpsError(400, 'A decision reason is required for HR review.', { comment: 'Required.' });
      if (action === 'HR_REJECT') {
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'REJECTED', escalatedToId: ctx.actorId } });
        await audit(tx, ctx.actorId, 'ATTENDANCE_CORRECTION_HR_REJECT', 'AttendanceCorrection', id, { workDate: c.workDate, comment }, ip);
      } else {
        // One statement: the database (AttendanceCorrectionRequest_hr_step_guard) requires escalatedToId to be recorded in
        // the same update that completes an escalated correction.
        const attendanceId = await apply(tx, c);
        await tx.attendanceCorrectionRequest.update({ where: { id }, data: { status: 'APPLIED', appliedAt: now, attendanceId, escalatedToId: ctx.actorId } });
        await audit(tx, ctx.actorId, 'ATTENDANCE_CORRECTION_HR_APPLY', 'AttendanceCorrection', id, correctionChange(c, attendanceId, comment), ip);
      }
    }
    const result = await tx.attendanceCorrectionRequest.findUniqueOrThrow({ where: { id }, select: CORR_SELECT });
    const title = { APPLIED: 'Attendance correction applied', REJECTED: 'Attendance correction rejected', ESCALATED: 'Attendance correction sent to HR' }[(result as { status: string }).status];
    if (title) await notify(tx, ctx.actorId, [c.employeeId], { type: 'SYSTEM', title, message: `Work date ${c.workDate}`, linkUrl: `/attendance/corrections/${id}` });
    return result;
  });
}

const correctionChange = (c: CorrectionRow, attendanceId: string, comment: string | null) => ({
  workDate: c.workDate, attendanceId, comment,
  before: { checkInTime: c.previousCheckInTime, checkOutTime: c.previousCheckOutTime, status: c.previousStatus },
  after: { checkInTime: c.requestedCheckInTime, checkOutTime: c.requestedCheckOutTime, status: c.requestedStatus },
});

// ===================================== HTTP =====================================

export interface AttendanceDeps extends OpsAuthDeps {
  db: OpsDb;
  now?: () => Date;
}
const VIEW = 'attendance.view';
const scopeOf = (ctx: ActorContext) => scopeWhere(ctx, VIEW, { employee: ['employeeId'], department: ['employee.departmentId'] });

/** GET /api/attendance — ?employeeId&from&to&status&page&pageSize within attendance.view scope. */
export async function handleListAttendance(request: Request, deps: AttendanceDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { employeeId: 'uuid', from: 'date', to: 'date', status: ATTENDANCE_STATUSES });
  if (!f.ok) return f.response;
  const scope = scopeOf(g.ctx);
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  if (v.employeeId) filter.employeeId = v.employeeId;
  if (v.status) filter.status = v.status;
  if (v.from || v.to) filter.date = { ...(v.from ? { gte: v.from } : {}), ...(v.to ? { lte: v.to } : {}) };
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [items, total] = await Promise.all([
      deps.db.attendance.findMany({ where, select: ATT_SELECT, orderBy: [{ date: 'desc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.attendance.count({ where }),
    ]);
    return json({ items, page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/attendance — { action: CHECK_IN | CHECK_OUT, notes? } for the actor's own record today. */
export async function handleAttendanceAction(request: Request, deps: AttendanceDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'attendance.checkin', true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['action', 'notes']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const action = oneOf(e, b.body, 'action', ['CHECK_IN', 'CHECK_OUT'] as const, true);
  const notes = text(e, b.body, 'notes', { max: CORRECTION_LIMITS.notes }) || null;
  if (action === 'CHECK_OUT' && notes) e.notes = 'notes can be given only at check-in.';
  if (Object.keys(e).length) return invalid(e);
  const now = deps.now?.() ?? new Date();
  try {
    const row = action === 'CHECK_IN' ? await checkIn(deps.db, g.ctx.actorId, notes, clientIp(request), now) : await checkOut(deps.db, g.ctx.actorId, clientIp(request), now);
    return json(row, action === 'CHECK_IN' ? 201 : 200);
  } catch (error) {
    return failure(error);
  }
}

/** GET /api/attendance/corrections — ?status&employeeId&from&to within attendance.view scope. */
export async function handleListCorrections(request: Request, deps: AttendanceDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: CORRECTION_STATUSES, employeeId: 'uuid', from: 'date', to: 'date' });
  if (!f.ok) return f.response;
  const scope = scopeOf(g.ctx);
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  if (v.status) filter.status = v.status;
  if (v.employeeId) filter.employeeId = v.employeeId;
  if (v.from || v.to) filter.workDate = { ...(v.from ? { gte: v.from } : {}), ...(v.to ? { lte: v.to } : {}) };
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [items, total] = await Promise.all([
      deps.db.attendanceCorrectionRequest.findMany({ where, select: CORR_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.attendanceCorrectionRequest.count({ where }),
    ]);
    return json({ items, page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/**
 * POST /api/attendance/corrections
 *   own request:          { workDate, reason, requestedCheckInTime?, requestedCheckOutTime?, requestedStatus? }  (attendance.correction.request)
 *   HR admin correction:  the same plus { employeeId }                                                            (attendance.correction.admin)
 */
export async function handleCreateCorrection(request: Request, deps: AttendanceDeps): Promise<NextResponse> {
  const g = await gate(request, deps, ['attendance.correction.request', 'attendance.correction.admin'], true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['employeeId', 'workDate', 'reason', 'requestedCheckInTime', 'requestedCheckOutTime', 'requestedStatus']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const employeeId = uuidField(e, b.body, 'employeeId');
  const workDate = dateKeyField(e, b.body, 'workDate', true);
  const reason = text(e, b.body, 'reason', { max: CORRECTION_LIMITS.reason, required: true });
  const values = validateCorrectionValues(b.body, e, workDate);
  if (Object.keys(e).length) return invalid(e);
  const input: CorrectionInput = { workDate: workDate!, reason: reason!, ...values };
  const today = orgToday(deps.now?.() ?? new Date());
  try {
    if (employeeId && employeeId !== g.ctx.actorId) {
      if (!g.ctx.holdings.has('attendance.correction.admin') && !g.ctx.departmentGrants.has('attendance.correction.admin')) return fail(403, 'You do not have permission to perform this action.');
      return json(await adminCorrection(deps.db, g.ctx, employeeId, input, clientIp(request), today), 201);
    }
    if (!g.ctx.holdings.has('attendance.correction.request')) return fail(403, 'You do not have permission to perform this action.');
    return json(await requestCorrection(deps.db, g.ctx.actorId, input, clientIp(request), today), 201);
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/attendance/corrections/[id] — { action: APPROVE | REJECT (reviewer) | HR_APPROVE | HR_REJECT (HR), comment? }. */
export async function handleReviewCorrection(request: Request, id: string, deps: AttendanceDeps): Promise<NextResponse> {
  const g = await gate(request, deps, ['attendance.correction.review', 'attendance.correction.admin'], true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['action', 'comment']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const action = oneOf(e, b.body, 'action', ['APPROVE', 'REJECT', 'HR_APPROVE', 'HR_REJECT'] as const, true);
  const hrDecision = action === 'HR_APPROVE' || action === 'HR_REJECT';
  const comment = text(e, b.body, 'comment', { max: CORRECTION_LIMITS.comment, required: hrDecision }) || null;
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    return json(await reviewCorrection(deps.db, g.ctx, id, action!, comment, clientIp(request), orgToday(deps.now?.() ?? new Date())));
  } catch (error) {
    return failure(error);
  }
}
