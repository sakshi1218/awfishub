// Phase 9.1: leave management (approved decisions D1 and D3).
//
// Stages (D1): MANAGER (the requester's actual reporting manager) -> HR -> OPERATIONS_HEAD. Never skipped, never
// substituted. DIRECTOR_ESCALATION is reached only by an explicit, commented ESCALATE decision of the current stage's
// approver; a Director holding leave.escalation.decide over the requester then approves (the request resumes at the
// mandatory stage AFTER the one that escalated) or rejects (final). No automatic escalation triggers or deadlines exist.
// Separation of duties: one person decides at most one stage of a request (so no single approver clears HR and
// Operations Head alone). Self-decision is refused here and by the database (rbac_leave_approval_guard).
// Types (D3): CASUAL, SICK, PRIVILEGE, UNPAID. Half Day is a duration (halfDayPortion), never a type.
// Not implemented (no approved rules): balances, entitlements, carry-forward, holiday calendars, weekly offs.
import type { NextResponse } from 'next/server';
import type { ActorContext } from '../authz-core';
import {
  audit, calendarDaysBetween, canSee, clientIp, employeeFacts, fail, failure, gate, holdsCode, invalid, isUuid, json, lockRow,
  OpsError, orgDateOf, orgMidnight, pageOf, queryFilters, readBody, referenceNumber, text, oneOf, dateKeyField,
  type Errors, type OpsAuthDeps, type OpsDb, type OpsTx,
} from './core';
import { andWhere, scopeWhere } from '../authz-core';
import { notify } from './notifications';

export const LEAVE_TYPES = ['CASUAL', 'SICK', 'PRIVILEGE', 'UNPAID'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = { CASUAL: 'Casual Leave', SICK: 'Sick Leave', PRIVILEGE: 'Paid/Earned Leave', UNPAID: 'Unpaid Leave' };
export const LEAVE_DURATIONS = ['FULL_DAY', 'HALF_DAY'] as const;
export const HALF_DAY_PORTIONS = ['FIRST_HALF', 'SECOND_HALF'] as const;
export type HalfDayPortion = (typeof HALF_DAY_PORTIONS)[number];
export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const STAGES = ['MANAGER', 'HR', 'OPERATIONS_HEAD', 'DIRECTOR_ESCALATION'] as const;
export type Stage = (typeof STAGES)[number];
export const MANDATORY: readonly Stage[] = ['MANAGER', 'HR', 'OPERATIONS_HEAD'];
export const STAGE_PERMISSION: Record<Stage, string> = {
  MANAGER: 'leave.approve.manager',
  HR: 'leave.approve.hr',
  OPERATIONS_HEAD: 'leave.approve.operations',
  DIRECTOR_ESCALATION: 'leave.escalation.decide',
};
export const LEAVE_LIMITS = { reason: 1000, comment: 1000 } as const; // no maximum leave length (none approved)

// ===================================== pure policy =====================================

export type LeaveInput = { leaveType: LeaveType; startDate: string; endDate: string; halfDayPortion: HalfDayPortion | null; totalDays: number; reason: string };

/** Validates a new leave request. Half day: one date and a portion; full day: no portion. Days are calendar days. */
export function validateLeaveInput(body: Record<string, unknown>): { ok: true; value: LeaveInput } | { ok: false; fields: Errors } {
  const e: Errors = {};
  const leaveType = oneOf(e, body, 'leaveType', LEAVE_TYPES, true);
  const startDate = dateKeyField(e, body, 'startDate', true);
  const endDate = dateKeyField(e, body, 'endDate') ?? startDate;
  const duration = oneOf(e, body, 'duration', LEAVE_DURATIONS) ?? 'FULL_DAY';
  const portion = oneOf(e, body, 'halfDayPortion', HALF_DAY_PORTIONS);
  const reason = text(e, body, 'reason', { max: LEAVE_LIMITS.reason, required: true });
  let totalDays = 0;
  if (startDate && endDate) {
    const span = calendarDaysBetween(startDate, endDate);
    if (span < 0) e.endDate = 'endDate must not be before startDate.';
    totalDays = span + 1;
  }
  if (duration === 'HALF_DAY') {
    if (!portion && !e.halfDayPortion) e.halfDayPortion = 'halfDayPortion (FIRST_HALF or SECOND_HALF) is required for a half day.';
    if (startDate && endDate && startDate !== endDate) e.endDate = 'A half day covers exactly one date.';
    totalDays = 0.5;
  } else if (portion) {
    e.halfDayPortion = 'halfDayPortion is allowed only when duration is HALF_DAY.';
  }
  if (Object.keys(e).length) return { ok: false, fields: e };
  return { ok: true, value: { leaveType: leaveType!, startDate: startDate!, endDate: endDate!, halfDayPortion: duration === 'HALF_DAY' ? portion! : null, totalDays, reason: reason! } };
}

export const FOUNDER_LEAVE_REFUSED = 'The Founder does not submit leave requests.';

/**
 * Do two pending/approved requests whose date ranges intersect conflict? Yes, unless both are half days with different
 * portions (FIRST_HALF and SECOND_HALF of the same date coexist; the same half twice, or a half day and a full day, do
 * not). Two half days always share their single date when their ranges intersect.
 */
export function conflicts(requested: string | null, existing: string | null): boolean {
  return !(requested && existing && requested !== existing);
}

export type Decision = 'APPROVE' | 'REJECT' | 'ESCALATE';
export type ApprovalRow = { stage: Stage; actorId: string; decision: 'APPROVED' | 'REJECTED' | 'ESCALATED' };
export type LeaveState = {
  employeeId: string;
  departmentId: string | null;
  reportingManagerId: string | null;
  status: string;
  currentStage: Stage | null;
  approvals: ApprovalRow[];
};

/** The mandatory stage after `stage`, or null when it was the last one. */
export function nextMandatory(stage: Stage): Stage | null {
  const i = MANDATORY.indexOf(stage);
  return i >= 0 && i < MANDATORY.length - 1 ? MANDATORY[i + 1] : null;
}

export type Transition =
  | { ok: true; record: ApprovalRow['decision']; nextStage: Stage | null; finalStatus: 'APPROVED' | 'REJECTED' | null }
  | { ok: false; status: 403 | 404 | 409 | 400; error: string };

/**
 * Decides whether `ctx` may take `decision` on a leave request in `state`, and what follows. Pure: the caller supplies
 * facts read under the request's row lock. Record scope uses the stage permission's own scope (a manager reaches direct
 * reports, a Director the reporting tree, HR and the Operations Head the organization).
 */
export function decideTransition(ctx: ActorContext, state: LeaveState, decision: Decision, comment: string | null): Transition {
  if (state.status !== 'PENDING' || !state.currentStage) return { ok: false, status: 409, error: 'This leave request is no longer pending.' };
  const stage = state.currentStage;
  const permission = STAGE_PERMISSION[stage];
  if (ctx.actorId === state.employeeId) return { ok: false, status: 403, error: 'You cannot decide your own leave request.' };
  if (!canSee(ctx, permission, [state.employeeId], [state.departmentId])) {
    // No permission at all: 403; permission but this request is outside the actor's scope: 404 (approved convention).
    return { ok: false, ...(ctx.holdings.has(permission) || ctx.departmentGrants.has(permission) ? { status: 404 as const, error: 'Not found.' } : { status: 403 as const, error: 'You are not an approver for this stage.' }) };
  }
  if (stage === 'MANAGER' && state.reportingManagerId !== ctx.actorId) {
    return { ok: false, status: 403, error: "Only the requester's reporting manager can decide the manager stage." };
  }
  if (state.approvals.some((a) => a.actorId === ctx.actorId)) {
    return { ok: false, status: 403, error: 'You have already decided another stage of this request.' };
  }
  if (stage === 'HR' && (decision === 'APPROVE' || decision === 'REJECT') && !comment?.trim()) {
    return { ok: false, status: 400, error: 'A decision reason is required for HR leave review.' };
  }
  if (decision === 'APPROVE') {
    if (stage === 'DIRECTOR_ESCALATION') {
      const escalated = state.approvals.find((a) => a.decision === 'ESCALATED');
      if (!escalated) return { ok: false, status: 409, error: 'The escalation record is missing.' };
      const next = nextMandatory(escalated.stage);
      return { ok: true, record: 'APPROVED', nextStage: next, finalStatus: next ? null : 'APPROVED' };
    }
    const next = nextMandatory(stage);
    return { ok: true, record: 'APPROVED', nextStage: next, finalStatus: next ? null : 'APPROVED' };
  }
  if (!comment) return { ok: false, status: 400, error: 'A comment is required to reject or escalate.' };
  if (decision === 'REJECT') return { ok: true, record: 'REJECTED', nextStage: null, finalStatus: 'REJECTED' };
  // ESCALATE: only from a mandatory stage, and only once per request (the database allows one row per stage).
  if (stage === 'DIRECTOR_ESCALATION' || state.approvals.some((a) => a.decision === 'ESCALATED')) {
    return { ok: false, status: 409, error: 'This request has already been escalated.' };
  }
  return { ok: true, record: 'ESCALATED', nextStage: 'DIRECTOR_ESCALATION', finalStatus: null };
}

// ===================================== persistence =====================================

const SELECT = {
  id: true, leaveNumber: true, employeeId: true, leaveType: true, halfDayPortion: true, startDate: true, endDate: true, totalDays: true,
  reason: true, status: true, currentStage: true, approvedById: true, approvedAt: true, rejectionReason: true, cancelledAt: true,
  cancelledById: true, createdAt: true, updatedAt: true,
  employee: { select: { id: true, employeeId: true, name: true, departmentId: true } },
} as const;

type LeaveRow = { startDate: Date; endDate: Date; halfDayPortion: string | null; leaveType: string } & Record<string, unknown>;
/** API shape: dates as India calendar dates, plus the display label and duration. */
export function present(row: LeaveRow) {
  const { startDate, endDate, ...rest } = row;
  return {
    ...rest,
    startDate: orgDateOf(startDate),
    endDate: orgDateOf(endDate),
    duration: row.halfDayPortion ? 'HALF_DAY' : 'FULL_DAY',
    leaveTypeLabel: LEAVE_TYPE_LABELS[row.leaveType as LeaveType] ?? row.leaveType,
  };
}

/** Requester's reporting manager must exist, be ACTIVE and hold leave.approve.manager: never substituted. */
async function assertManagerAvailable(tx: OpsTx, employeeId: string) {
  const facts = (await employeeFacts(tx, [employeeId])).get(employeeId);
  if (!facts) throw new OpsError(404, 'Employee not found.');
  // Approved: the Founder has no leave-submission workflow. Refused even if a reporting manager is set on the record.
  if (facts.isFounder) throw new OpsError(403, FOUNDER_LEAVE_REFUSED);
  const managerId = facts.reportingManagerId;
  const manager = managerId ? (await employeeFacts(tx, [managerId])).get(managerId) : undefined;
  if (!manager || manager.status !== 'ACTIVE' || !(await holdsCode(tx, manager.id, STAGE_PERMISSION.MANAGER))) {
    throw new OpsError(409, 'Your reporting manager is missing, inactive or not an authorized leave approver. Ask HR to correct your reporting line before requesting leave.');
  }
  return facts;
}

export async function createLeave(db: OpsDb, actorId: string, input: LeaveInput, ip: string | null) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(`SELECT 1 FROM public."Employee" WHERE "id" = $1::uuid FOR UPDATE`, actorId); // one request at a time per employee
        const requester = await assertManagerAvailable(tx, actorId);
        const start = orgMidnight(input.startDate);
        const end = orgMidnight(input.endDate);
        const existing = await tx.leaveRequest.findMany({
          where: { employeeId: actorId, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: end }, endDate: { gte: start } },
          select: { leaveNumber: true, halfDayPortion: true },
          orderBy: { createdAt: 'asc' },
        });
        const clash = existing.find((x) => conflicts(input.halfDayPortion, x.halfDayPortion));
        if (clash) throw new OpsError(409, `These dates overlap your pending or approved leave ${clash.leaveNumber}.`);
        const row = await tx.leaveRequest.create({
          data: {
            leaveNumber: referenceNumber('LV'), employeeId: actorId, leaveType: input.leaveType, startDate: start, endDate: end,
            totalDays: input.totalDays, halfDayPortion: input.halfDayPortion, reason: input.reason, status: 'PENDING', currentStage: 'MANAGER',
          },
          select: SELECT,
        });
        await audit(tx, actorId, 'LEAVE_REQUEST', 'Leave', row.id, { leaveNumber: row.leaveNumber, leaveType: input.leaveType, startDate: input.startDate, endDate: input.endDate, halfDayPortion: input.halfDayPortion, totalDays: input.totalDays }, ip);
        // The manager stage's decider is the requester's reporting manager, verified above.
        await notify(tx, actorId, [requester.reportingManagerId], { type: 'LEAVE', title: 'Leave request awaiting your decision', message: row.leaveNumber, linkUrl: `/leave/${row.id}` });
        return row;
      });
    } catch (error) {
      const target = (error as { meta?: { target?: unknown } })?.meta?.target;
      if ((error as { code?: unknown })?.code === 'P2002' && JSON.stringify(target ?? '').includes('leaveNumber') && attempt < 2) continue;
      throw error;
    }
  }
  throw new OpsError(409, 'Could not allocate a leave number. Please retry.');
}

async function loadState(tx: OpsTx, id: string): Promise<(LeaveState & { leaveNumber: string }) | null> {
  if (!(await lockRow(tx, 'LeaveRequest', id))) return null;
  const row = await tx.leaveRequest.findUnique({
    where: { id },
    select: {
      leaveNumber: true, employeeId: true, status: true, currentStage: true,
      employee: { select: { departmentId: true, reportingManagerId: true } },
      approvals: { select: { stage: true, actorId: true, decision: true }, orderBy: { decidedAt: 'asc' } },
    },
  });
  if (!row) return null;
  return {
    leaveNumber: row.leaveNumber, employeeId: row.employeeId, status: row.status, currentStage: (row.currentStage as Stage | null) ?? null,
    departmentId: row.employee.departmentId, reportingManagerId: row.employee.reportingManagerId,
    approvals: row.approvals as ApprovalRow[],
  };
}

export async function decideLeave(db: OpsDb, ctx: ActorContext, id: string, decision: Decision, comment: string | null, ip: string | null) {
  return db.$transaction(async (tx) => {
    const state = await loadState(tx, id);
    if (!state) throw new OpsError(404, 'Not found.');
    const t = decideTransition(ctx, state, decision, comment);
    if (!t.ok) throw new OpsError(t.status === 400 ? 400 : t.status, t.error);
    const stage = state.currentStage!;
    await tx.leaveApproval.create({ data: { leaveRequestId: id, stage, actorId: ctx.actorId, decision: t.record, comment } });
    const now = new Date();
    if (t.finalStatus === 'APPROVED') {
      await tx.leaveRequest.update({ where: { id }, data: { status: 'APPROVED', currentStage: null, approvedById: ctx.actorId, approvedAt: now } });
    } else if (t.finalStatus === 'REJECTED') {
      await tx.leaveRequest.update({ where: { id }, data: { status: 'REJECTED', currentStage: null, rejectionReason: comment } });
    } else {
      await tx.leaveRequest.update({ where: { id }, data: { currentStage: t.nextStage } });
    }
    await audit(tx, ctx.actorId, `LEAVE_${t.record}`, 'Leave', id, { leaveNumber: state.leaveNumber, stage, nextStage: t.nextStage, finalStatus: t.finalStatus, comment }, ip);
    const title = t.finalStatus === 'APPROVED' ? 'Leave approved' : t.finalStatus === 'REJECTED' ? 'Leave rejected' : 'Leave request moved to the next stage';
    await notify(tx, ctx.actorId, [state.employeeId], { type: 'LEAVE', title, message: `${state.leaveNumber}${t.nextStage ? `: now at ${t.nextStage}` : ''}`, linkUrl: `/leave/${id}` });
    return tx.leaveRequest.findUniqueOrThrow({ where: { id }, select: { ...SELECT, approvals: { select: APPROVAL_SELECT, orderBy: { decidedAt: 'asc' } } } });
  });
}

export async function cancelLeave(db: OpsDb, actorId: string, id: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    const state = await loadState(tx, id);
    if (!state || state.employeeId !== actorId) throw new OpsError(404, 'Not found.'); // only one's own request (CHECK too)
    if (state.status !== 'PENDING') throw new OpsError(409, 'Only a pending leave request can be cancelled.');
    await tx.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED', currentStage: null, cancelledAt: new Date(), cancelledById: actorId } });
    await audit(tx, actorId, 'LEAVE_CANCEL', 'Leave', id, { leaveNumber: state.leaveNumber, stageAtCancellation: state.currentStage }, ip);
    return tx.leaveRequest.findUniqueOrThrow({ where: { id }, select: SELECT });
  });
}

const APPROVAL_SELECT = { id: true, stage: true, decision: true, comment: true, decidedAt: true, actor: { select: { id: true, employeeId: true, name: true } } } as const;

// ===================================== HTTP =====================================

export interface LeaveDeps extends OpsAuthDeps {
  db: OpsDb;
}

const VIEW = 'leave.view';
const SCOPE_FIELDS = { employee: ['employeeId'], department: ['employee.departmentId'] } as const;

/** GET /api/leave — ?status&stage&employeeId&from&to&page&pageSize (filters only narrow the leave.view scope). */
export async function handleListLeave(request: Request, deps: LeaveDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { status: LEAVE_STATUSES, stage: STAGES, employeeId: 'uuid', from: 'date', to: 'date' });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, VIEW, { employee: [...SCOPE_FIELDS.employee], department: [...SCOPE_FIELDS.department] });
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  if (v.status) filter.status = v.status;
  if (v.stage) filter.currentStage = v.stage;
  if (v.employeeId) filter.employeeId = v.employeeId;
  if (v.from) filter.endDate = { gte: orgMidnight(v.from) };
  if (v.to) filter.startDate = { lte: orgMidnight(v.to) };
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [rows, total] = await Promise.all([
      deps.db.leaveRequest.findMany({ where, select: SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.leaveRequest.count({ where }),
    ]);
    return json({ items: rows.map(present), page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/** GET /api/leave/[id] — one request with its approval history (leave.view scope; 404 outside it). */
export async function handleGetLeave(request: Request, id: string, deps: LeaveDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const row = await deps.db.leaveRequest.findUnique({ where: { id }, select: { ...SELECT, approvals: { select: APPROVAL_SELECT, orderBy: { decidedAt: 'asc' } } } });
    if (!row || !canSee(g.ctx, VIEW, [row.employeeId], [row.employee.departmentId])) return fail(404, 'Not found.');
    return json(present(row));
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/leave — the actor's own request: { leaveType, startDate, endDate?, duration?, halfDayPortion?, reason }. */
export async function handleCreateLeave(request: Request, deps: LeaveDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'leave.request', true);
  if (!g.ok) return g.response;
  // The Founder holds every permission, leave.request included, but has no leave workflow (approved): refused before the
  // body is read. createLeave refuses again from the database (rbac_is_founder), whatever the reporting line says.
  if (g.ctx.isFounder) return fail(403, FOUNDER_LEAVE_REFUSED);
  const b = await readBody(request, ['leaveType', 'startDate', 'endDate', 'duration', 'halfDayPortion', 'reason']);
  if (!b.ok) return b.response;
  const v = validateLeaveInput(b.body);
  if (!v.ok) return invalid(v.fields);
  try {
    return json(present(await createLeave(deps.db, g.ctx.actorId, v.value, clientIp(request))), 201);
  } catch (error) {
    return failure(error);
  }
}

/**
 * PATCH /api/leave/[id] — { action: APPROVE | REJECT | ESCALATE | CANCEL, comment? }. Decisions need the current
 * stage's permission over this request; CANCEL is the requester's own, while PENDING, with leave.cancel_own.
 */
export async function handleUpdateLeave(request: Request, id: string, deps: LeaveDeps): Promise<NextResponse> {
  const g = await gate(request, deps, [...Object.values(STAGE_PERMISSION), 'leave.cancel_own'], true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['action', 'comment']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const action = oneOf(e, b.body, 'action', ['APPROVE', 'REJECT', 'ESCALATE', 'CANCEL'] as const, true);
  const comment = text(e, b.body, 'comment', { max: LEAVE_LIMITS.comment }) || null;
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    if (action === 'CANCEL') {
      if (!g.ctx.holdings.has('leave.cancel_own')) return fail(403, 'You do not have permission to perform this action.');
      return json(present(await cancelLeave(deps.db, g.ctx.actorId, id, clientIp(request))));
    }
    return json(present(await decideLeave(deps.db, g.ctx, id, action!, comment, clientIp(request))));
  } catch (error) {
    return failure(error);
  }
}
