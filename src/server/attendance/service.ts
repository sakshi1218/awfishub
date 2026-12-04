import type { z } from 'zod';
import type { Actor } from '@/server/common/actor';
import { canViewOthers, employeeInScope, teamScope } from '@/server/common/access';
import { conflict, forbidden, notFound, validationError } from '@/server/common/errors';
import { inclusiveDays, isLate, localDate, monthRange, workedMinutes, type AttendancePolicy } from './policy';
import { DuplicateAttendanceError, type AttendanceRepository, type AttendanceRow, type EmployeeSummary } from './repository';
import type { checkInBody, employeeHistoryQuery, myHistoryQuery, rosterQuery, summaryQuery } from './schemas';

export type AttendanceDeps = {
  repo: AttendanceRepository;
  now: () => Date;
  policy: AttendancePolicy;
};

export type AttendanceRecordDto = {
  id: string;
  employee: EmployeeSummary;
  workDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  workedMinutes: number | null;
  status: string;
  location: string | null;
};

export type DayStatus = 'PRESENT' | 'LATE' | 'HALF_DAY' | 'ABSENT' | 'ON_LEAVE' | 'NOT_CHECKED_IN';

export function toDto(row: AttendanceRow): AttendanceRecordDto {
  return {
    id: row.id,
    employee: row.employee,
    workDate: row.workDate,
    checkInAt: row.checkInAt?.toISOString() ?? null,
    checkOutAt: row.checkOutAt?.toISOString() ?? null,
    workedMinutes: workedMinutes(row.checkInAt, row.checkOutAt),
    status: row.status,
    location: row.location,
  };
}

const today = (deps: AttendanceDeps) => localDate(deps.now(), deps.policy.timeZone);

// ---------------------------------------------------------------- check-in/out

/** Employee checks in for the current company-timezone day. Records are never overwritten. */
export async function checkIn(actor: Actor, input: z.infer<typeof checkInBody>, deps: AttendanceDeps) {
  const now = deps.now();
  const workDate = localDate(now, deps.policy.timeZone);

  if (await deps.repo.findForDay(actor.id, workDate)) {
    throw conflict('ALREADY_CHECKED_IN', 'You have already checked in today.');
  }
  try {
    const row = await deps.repo.createCheckIn({
      employeeId: actor.id,
      workDate,
      checkInAt: now,
      status: isLate(now, deps.policy) ? 'LATE' : 'PRESENT',
      location: input.location,
    });
    return toDto(row);
  } catch (error) {
    if (error instanceof DuplicateAttendanceError) {
      throw conflict('ALREADY_CHECKED_IN', 'You have already checked in today.');
    }
    throw error;
  }
}

/** Employee checks out once, after checking in, on the same company-timezone day. */
export async function checkOut(actor: Actor, deps: AttendanceDeps) {
  const now = deps.now();
  const record = await deps.repo.findForDay(actor.id, localDate(now, deps.policy.timeZone));

  if (!record || !record.checkInAt) throw conflict('NOT_CHECKED_IN', 'Check in before checking out.');
  if (record.checkOutAt) throw conflict('ALREADY_CHECKED_OUT', 'You have already checked out today.');

  const minutes = workedMinutes(record.checkInAt, now) ?? 0;
  const updated = await deps.repo.closeCheckOut(record.id, now, Math.round((minutes / 60) * 100) / 100);
  if (!updated) throw conflict('ALREADY_CHECKED_OUT', 'You have already checked out today.');
  return toDto(updated);
}

// ---------------------------------------------------------------- history

function resolveRange(query: { from?: string; to?: string }, deps: AttendanceDeps) {
  const to = query.to ?? today(deps);
  const from = query.from ?? `${to.slice(0, 7)}-01`;
  if (from > to) throw validationError({ from: '`from` must be on or before `to`.' });
  if (inclusiveDays(from, to) > deps.policy.maxRangeDays) {
    throw validationError({ to: `Date range cannot exceed ${deps.policy.maxRangeDays} days.` });
  }
  return { from, to };
}

/** Loads another employee only if the actor may see them (out-of-scope looks like "not found"). */
async function loadVisibleEmployee(actor: Actor, employeeId: string, deps: AttendanceDeps): Promise<EmployeeSummary> {
  if (employeeId !== actor.id && !canViewOthers(actor)) {
    throw forbidden("You can only view your own attendance.");
  }
  const employee = await deps.repo.findEmployee(employeeId);
  if (!employee || !employeeInScope(teamScope(actor), employee)) throw notFound('Employee not found.');
  const { id, employeeNumber, name, designation, departmentId } = employee;
  return { id, employeeNumber, name, designation, departmentId };
}

export async function myHistory(actor: Actor, query: z.infer<typeof myHistoryQuery>, deps: AttendanceDeps) {
  const range = resolveRange(query, deps);
  const rows = await deps.repo.listForEmployee(actor.id, range.from, range.to);
  return { ...range, records: rows.map(toDto) };
}

export async function employeeHistory(actor: Actor, query: z.infer<typeof employeeHistoryQuery>, deps: AttendanceDeps) {
  const employee = await loadVisibleEmployee(actor, query.employeeId, deps);
  const range = resolveRange(query, deps);
  const rows = await deps.repo.listForEmployee(employee.id, range.from, range.to);
  return { employee, ...range, records: rows.map(toDto) };
}

// ---------------------------------------------------------------- monthly summary

export async function monthlySummary(actor: Actor, query: z.infer<typeof summaryQuery>, deps: AttendanceDeps) {
  const todayStr = today(deps);
  const month = query.month ?? todayStr.slice(0, 7);
  const employee = await loadVisibleEmployee(actor, query.employeeId ?? actor.id, deps);
  const { from, to } = monthRange(month);
  const records = (await deps.repo.listForEmployee(employee.id, from, to)).map(toDto);

  const count = (status: string) => records.filter((r) => r.status === status).length;
  const completed = records.filter((r) => r.workedMinutes !== null);
  const totalWorkedMinutes = completed.reduce((sum, r) => sum + (r.workedMinutes ?? 0), 0);

  return {
    employee,
    month,
    from,
    to,
    daysCheckedIn: records.filter((r) => r.checkInAt !== null).length,
    presentDays: count('PRESENT'),
    lateDays: count('LATE'),
    halfDays: count('HALF_DAY'),
    absentDays: count('ABSENT'),
    onLeaveDays: count('ON_LEAVE'),
    missingCheckOutDays: records.filter((r) => r.checkInAt && !r.checkOutAt && r.workDate < todayStr).length,
    totalWorkedMinutes,
    averageWorkedMinutes: completed.length ? Math.round(totalWorkedMinutes / completed.length) : null,
    lateTrackingEnabled: deps.policy.lateAfter !== null,
  };
}

// ---------------------------------------------------------------- daily roster

/** Daily attendance for every active employee the actor may see. */
export async function dailyRoster(actor: Actor, query: z.infer<typeof rosterQuery>, deps: AttendanceDeps) {
  if (!canViewOthers(actor)) throw forbidden('You do not have access to team attendance.');

  const todayStr = today(deps);
  const date = query.date ?? todayStr;
  if (date > todayStr) throw validationError({ date: 'The roster cannot be shown for a future date.' });

  const employees = await deps.repo.listActiveEmployees(teamScope(actor), query.departmentId);
  const ids = employees.map((e) => e.id);
  const [records, onLeave] = await Promise.all([
    deps.repo.listForDay(ids, date),
    deps.repo.employeesOnApprovedLeave(ids, date),
  ]);
  const byEmployee = new Map(records.map((r) => [r.employeeId, r]));

  const rows = employees.map((employee) => {
    const record = byEmployee.get(employee.id);
    let dayStatus: DayStatus;
    if (record) dayStatus = record.status as DayStatus;
    else if (onLeave.has(employee.id)) dayStatus = 'ON_LEAVE';
    else dayStatus = date < todayStr ? 'ABSENT' : 'NOT_CHECKED_IN';
    return { employee, record: record ? toDto(record) : null, dayStatus };
  });

  const totals: Record<string, number> = {};
  for (const row of rows) totals[row.dayStatus] = (totals[row.dayStatus] ?? 0) + 1;

  return { date, totals, rows };
}
