import type { z } from 'zod';
import type { Actor } from '@/server/common/actor';
import { approvalScope, canViewOthers, employeeInScope, teamScope } from '@/server/common/access';
import { ApiError, conflict, forbidden, notFound, validationError } from '@/server/common/errors';
import { inclusiveDays, localDate } from '@/server/common/time';
import {
  computeBalance,
  overlaps,
  paidDaysInYear,
  requestDays,
  usesPaidBalance,
  yearsCovered,
  type LeavePolicy,
} from './policy';
import type { LeaveEmployee, LeaveGuard, LeaveRepository, LeaveRow } from './repository';
import type { applyBody, approvalsQuery, approveBody, balanceQuery, listQuery, myLeaveQuery, rejectBody } from './schemas';

export type LeaveDeps = { repo: LeaveRepository; now: () => Date; policy: LeavePolicy };

export type LeaveDto = {
  id: string;
  leaveNumber: string;
  employee: LeaveRow['employee'];
  leaveType: string;
  halfDayPortion: string | null;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: string;
  decidedBy: LeaveRow['decidedBy'];
  decidedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
};

export function toDto(row: LeaveRow): LeaveDto {
  return {
    id: row.id,
    leaveNumber: row.leaveNumber,
    employee: row.employee,
    leaveType: row.leaveType,
    halfDayPortion: row.halfDayPortion,
    startDate: row.startDate,
    endDate: row.endDate,
    totalDays: row.totalDays,
    reason: row.reason,
    status: row.status,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    cancelledAt: row.status === 'CANCELLED' ? row.updatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const today = (deps: LeaveDeps) => localDate(deps.now(), deps.policy.timeZone);
const ACTIVE_STATUSES = ['PENDING', 'APPROVED'];
const TYPE_LABEL: Record<string, string> = { PAID: 'Paid Leave', UNPAID: 'Unpaid Leave', HALF_DAY: 'Half Day', WEEKLY_OFF: 'Weekly Off' };
const summarize = (l: Pick<LeaveRow, 'leaveType' | 'startDate' | 'endDate' | 'totalDays'>) =>
  `${TYPE_LABEL[l.leaveType] ?? l.leaveType}, ${l.startDate === l.endDate ? l.startDate : `${l.startDate} to ${l.endDate}`} (${l.totalDays} day${l.totalDays === 1 ? '' : 's'})`;

async function requireEmployee(deps: LeaveDeps, id: string) {
  const employee = await deps.repo.getEmployee(id);
  if (!employee) throw notFound('Employee not found.');
  return employee;
}

/** People notified about a request: reporting manager, else director, else HR. Never the applicant. */
async function approverRecipients(deps: LeaveDeps, applicant: LeaveEmployee) {
  const direct = applicant.reportingManagerId ?? applicant.reportingDirectorId;
  const ids = direct ? [direct] : await deps.repo.hrEmployeeIds();
  return ids.filter((id) => id !== applicant.id);
}

/** Checks that each calendar year touched by `leave` has enough paid balance. */
function assertBalance(
  employee: LeaveEmployee,
  existing: LeaveRow[],
  leave: Pick<LeaveRow, 'leaveType' | 'startDate' | 'endDate'>,
  includePending: boolean,
  deps: LeaveDeps,
) {
  if (!usesPaidBalance(leave.leaveType)) return;
  const todayStr = today(deps);
  for (const year of yearsCovered(leave.startDate, leave.endDate)) {
    const needed = paidDaysInYear(leave, year);
    if (!needed) continue;
    const balance = computeBalance(employee.joiningDate, existing, year, todayStr, deps.policy);
    const available = includePending ? balance.availableToRequestDays : balance.remainingDays;
    if (needed > available) {
      throw conflict(
        'INSUFFICIENT_BALANCE',
        `Not enough paid leave in ${year}: ${needed} day(s) requested, ${available} available.`,
      );
    }
  }
}

// ---------------------------------------------------------------- apply

export async function applyForLeave(actor: Actor, input: z.infer<typeof applyBody>, deps: LeaveDeps) {
  const { leaveType, startDate, reason } = input;
  let endDate = input.endDate;
  let halfDayPortion: string | null = null;

  if (leaveType === 'HALF_DAY') {
    if (!input.halfDayPortion) throw validationError({ halfDayPortion: 'Choose the first or second half.' });
    if (endDate && endDate !== startDate) throw validationError({ endDate: 'A half day must start and end on the same date.' });
    endDate = startDate;
    halfDayPortion = input.halfDayPortion;
  } else {
    if (input.halfDayPortion) throw validationError({ halfDayPortion: 'Only half-day requests have a portion.' });
    if (!endDate) throw validationError({ endDate: 'Choose an end date.' });
  }
  if (endDate < startDate) throw validationError({ endDate: 'The end date must be on or after the start date.' });
  if (inclusiveDays(startDate, endDate) > deps.policy.maxRequestDays) {
    throw validationError({ endDate: `A single request cannot exceed ${deps.policy.maxRequestDays} days.` });
  }
  const currentYear = Number(today(deps).slice(0, 4));
  const outOfWindow = (d: string) => Math.abs(Number(d.slice(0, 4)) - currentYear) > deps.policy.yearWindow;
  if (outOfWindow(startDate) || outOfWindow(endDate)) {
    throw validationError({ startDate: 'Leave dates must be within one year of the current year.' });
  }

  const employee = await requireEmployee(deps, actor.id);
  const draft = { leaveType, halfDayPortion, startDate, endDate, status: 'PENDING' };

  if (usesPaidBalance(leaveType)) {
    const balance = computeBalance(employee.joiningDate, [], currentYear, today(deps), deps.policy);
    if (!balance.isEligible) {
      throw conflict(
        'NOT_ELIGIBLE',
        balance.eligibilityDate
          ? `Paid Leave and Half Day are unavailable until probation completes on ${balance.eligibilityDate}.`
          : 'Paid Leave and Half Day are unavailable because your joining date is missing.',
      );
    }
  }

  // Overlap and balance are checked inside the write transaction (safe against double submits).
  const guard: LeaveGuard = {
    statuses: ACTIVE_STATUSES,
    check: (existing) => {
      const clash = existing.find((other) => overlaps(draft, other));
      if (clash) {
        throw conflict('OVERLAPPING_LEAVE', `These dates overlap your ${clash.status.toLowerCase()} request ${clash.leaveNumber}.`);
      }
      assertBalance(employee, existing, draft, true, deps);
    },
  };

  const totalDays = requestDays(leaveType, startDate, endDate);
  const summary = summarize({ leaveType, startDate, endDate, totalDays });
  const row = await deps.repo.create(
    { employeeId: actor.id, leaveType, halfDayPortion, startDate, endDate, totalDays, reason },
    {
      audit: { actorId: actor.id, action: 'CREATE', details: { status: 'PENDING', leaveType, halfDayPortion, startDate, endDate, totalDays } },
      notify: { recipientIds: await approverRecipients(deps, employee), title: `New leave request: ${employee.name}`, message: `${employee.name} requested ${summary}.` },
    },
    guard,
  );
  return toDto(row);
}

// ---------------------------------------------------------------- own requests

export async function myLeave(actor: Actor, query: z.infer<typeof myLeaveQuery>, deps: LeaveDeps) {
  const range = query.year ? { from: `${query.year}-01-01`, to: `${query.year}-12-31` } : undefined;
  const rows = await deps.repo.listForEmployee(actor.id, query.status ? [query.status] : undefined, range);
  return { requests: rows.map(toDto) };
}

export async function cancelLeave(actor: Actor, id: string, deps: LeaveDeps) {
  const leave = await deps.repo.findById(id);
  if (!leave || leave.employee.id !== actor.id) throw notFound('Leave request not found.');
  if (leave.status !== 'PENDING') throw conflict('INVALID_STATE', 'Only pending leave requests can be cancelled.');

  const employee = await requireEmployee(deps, actor.id);
  const updated = await deps.repo.decide(
    id,
    { status: 'CANCELLED' },
    {
      audit: { actorId: actor.id, action: 'CANCEL', details: { from: 'PENDING', to: 'CANCELLED' } },
      notify: { recipientIds: await approverRecipients(deps, employee), title: `Leave request cancelled: ${employee.name}`, message: `${employee.name} cancelled ${leave.leaveNumber} (${summarize(leave)}).` },
    },
  );
  if (!updated) throw conflict('INVALID_STATE', 'Only pending leave requests can be cancelled.');
  return toDto(updated);
}

// ---------------------------------------------------------------- balance

export async function leaveBalance(actor: Actor, query: z.infer<typeof balanceQuery>, deps: LeaveDeps) {
  const employeeId = query.employeeId ?? actor.id;
  if (employeeId !== actor.id) {
    if (!canViewOthers(actor)) throw forbidden('You can only view your own leave balance.');
    const other = await deps.repo.getEmployee(employeeId);
    if (!other || !employeeInScope(teamScope(actor), other)) throw notFound('Employee not found.');
  }
  const employee = await requireEmployee(deps, employeeId);
  const year = query.year ?? Number(today(deps).slice(0, 4));
  const requests = await deps.repo.listForEmployee(employeeId, ACTIVE_STATUSES, { from: `${year}-01-01`, to: `${year}-12-31` });
  return {
    employee: { id: employee.id, employeeNumber: employee.employeeNumber, name: employee.name, designation: employee.designation, departmentId: employee.departmentId },
    ...computeBalance(employee.joiningDate, requests, year, today(deps), deps.policy),
  };
}

// ---------------------------------------------------------------- approvals

/** Approvers: HR and the founder for anyone; managers/directors for their team. Never themselves. */
async function loadForDecision(actor: Actor, id: string, deps: LeaveDeps) {
  if (!canViewOthers(actor)) throw forbidden('You are not allowed to approve or reject leave.');
  const leave = await deps.repo.findById(id);
  if (!leave) throw notFound('Leave request not found.');
  if (leave.employee.id === actor.id) {
    throw new ApiError(403, 'SELF_APPROVAL_FORBIDDEN', 'You cannot approve or reject your own leave request.');
  }
  const applicant = await requireEmployee(deps, leave.employee.id);
  if (!employeeInScope(teamScope(actor), applicant)) throw notFound('Leave request not found.');
  // Visible but not decidable (e.g. a manager and their own director's request): Founder/HR decide.
  if (!employeeInScope(approvalScope(actor), applicant)) {
    throw forbidden('This request must be approved by HR or the founder.');
  }
  if (leave.status !== 'PENDING') throw conflict('INVALID_STATE', `This request is already ${leave.status.toLowerCase()}.`);
  return { leave, applicant };
}

export async function approveLeave(actor: Actor, id: string, input: z.infer<typeof approveBody>, deps: LeaveDeps) {
  const { leave, applicant } = await loadForDecision(actor, id, deps);
  // Re-check the balance against approved requests only (another approval may have used it),
  // inside the write transaction so two simultaneous approvals cannot both pass.
  const guard: LeaveGuard = { statuses: ['APPROVED'], check: (approved) => assertBalance(applicant, approved, leave, false, deps) };

  const updated = await deps.repo.decide(
    id,
    { status: 'APPROVED', decidedById: actor.id, decidedAt: deps.now() },
    {
      audit: { actorId: actor.id, action: 'APPROVE', details: { from: 'PENDING', to: 'APPROVED', ...(input.comment ? { comment: input.comment } : {}) } },
      notify: { recipientIds: [applicant.id], title: 'Leave request approved', message: `Your leave request ${leave.leaveNumber} (${summarize(leave)}) was approved by ${actor.name}.` },
    },
    guard,
  );
  if (!updated) throw conflict('INVALID_STATE', 'This request was already decided.');
  return toDto(updated);
}

export async function rejectLeave(actor: Actor, id: string, input: z.infer<typeof rejectBody>, deps: LeaveDeps) {
  const { leave, applicant } = await loadForDecision(actor, id, deps);
  const updated = await deps.repo.decide(
    id,
    { status: 'REJECTED', decidedById: actor.id, decidedAt: deps.now(), rejectionReason: input.reason },
    {
      audit: { actorId: actor.id, action: 'REJECT', details: { from: 'PENDING', to: 'REJECTED', reason: input.reason } },
      notify: { recipientIds: [applicant.id], title: 'Leave request rejected', message: `Your leave request ${leave.leaveNumber} (${summarize(leave)}) was rejected: ${input.reason}` },
    },
  );
  if (!updated) throw conflict('INVALID_STATE', 'This request was already decided.');
  return toDto(updated);
}

export async function approvalQueue(actor: Actor, query: z.infer<typeof approvalsQuery>, deps: LeaveDeps) {
  if (!canViewOthers(actor)) throw forbidden('You are not allowed to approve leave.');
  const page = await deps.repo.listInScope(approvalScope(actor), { status: 'PENDING', excludeEmployeeId: actor.id }, query);
  return { data: page.rows.map(toDto), nextCursor: page.nextCursor };
}

// ---------------------------------------------------------------- listing and detail

export async function listLeave(actor: Actor, query: z.infer<typeof listQuery>, deps: LeaveDeps) {
  if (!canViewOthers(actor)) throw forbidden('Use /api/leave/me to see your own requests.');
  if (query.from && query.to && query.from > query.to) throw validationError({ from: '`from` must be on or before `to`.' });
  const { cursor, limit, ...filters } = query;
  const page = await deps.repo.listInScope(teamScope(actor), filters, { cursor, limit });
  return { data: page.rows.map(toDto), nextCursor: page.nextCursor };
}

/** One request plus its full history. Visible to the applicant and to approvers in scope. */
export async function leaveDetail(actor: Actor, id: string, deps: LeaveDeps) {
  const leave = await deps.repo.findById(id);
  if (!leave) throw notFound('Leave request not found.');
  let canDecide = false;
  if (leave.employee.id !== actor.id) {
    const applicant = await deps.repo.getEmployee(leave.employee.id);
    if (!canViewOthers(actor) || !applicant || !employeeInScope(teamScope(actor), applicant)) {
      throw notFound('Leave request not found.');
    }
    canDecide = leave.status === 'PENDING' && employeeInScope(approvalScope(actor), applicant);
  }
  const history = await deps.repo.history(id);
  return {
    leave: toDto(leave),
    history: history.map((h) => ({ ...h, at: h.at.toISOString() })),
    canDecide,
  };
}
