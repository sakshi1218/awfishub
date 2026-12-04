/**
 * Leave policy A (confirmed by the user on 2026-12-04), matching the existing UI rules in
 * src/lib/leave.ts:
 *  - Types: PAID, UNPAID, HALF_DAY, WEEKLY_OFF.
 *  - PAID and HALF_DAY need completed probation (6 calendar months after joining).
 *  - 16 paid days per calendar year; pro-rated in the year probation ends, rounded down to 0.5.
 *  - HALF_DAY uses 0.5 paid days; UNPAID and WEEKLY_OFF do not use the paid balance.
 */
import { COMPANY_TIME_ZONE, inclusiveDays } from '@/server/common/time';

export const LEAVE_TYPES = ['PAID', 'UNPAID', 'HALF_DAY', 'WEEKLY_OFF'] as const;
export const HALF_DAY_PORTIONS = ['FIRST_HALF', 'SECOND_HALF'] as const;
export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export type LeaveType = (typeof LEAVE_TYPES)[number];
export type HalfDayPortion = (typeof HALF_DAY_PORTIONS)[number];
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export type LeavePolicy = {
  timeZone: string;
  paidDaysPerYear: number;
  probationMonths: number;
  /** Validation guard (adjustable, not HR policy): longest single request. */
  maxRequestDays: number;
  /** Validation guard: requests must fall within this many years of the current year. */
  yearWindow: number;
};

export const LEAVE_POLICY: LeavePolicy = {
  timeZone: COMPANY_TIME_ZONE,
  paidDaysPerYear: 16,
  probationMonths: 6,
  maxRequestDays: 92,
  yearWindow: 1,
};

/** The fields of a leave request that the policy needs. Dates are "YYYY-MM-DD". */
export type LeaveLike = {
  leaveType: string;
  halfDayPortion: string | null;
  startDate: string;
  endDate: string;
  status: string;
};

export const usesPaidBalance = (leaveType: string) => leaveType === 'PAID' || leaveType === 'HALF_DAY';

/** Days a request covers: 0.5 for a half day, otherwise inclusive calendar days. */
export function requestDays(leaveType: string, startDate: string, endDate: string) {
  return leaveType === 'HALF_DAY' ? 0.5 : inclusiveDays(startDate, endDate);
}

function addCalendarMonths(date: string, months: number) {
  const [y, m, d] = date.split('-').map(Number);
  const target = m - 1 + months;
  const year = y + Math.floor(target / 12);
  const month = ((target % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** Date from which paid leave is available (joining date + probation), or null if unknown. */
export function eligibilityDate(joiningDate: string | null, policy = LEAVE_POLICY) {
  return joiningDate ? addCalendarMonths(joiningDate, policy.probationMonths) : null;
}

/** Paid days granted for `year`, given eligibility is judged as of `today`. */
export function entitlementForYear(joiningDate: string | null, year: number, today: string, policy = LEAVE_POLICY) {
  const eligibility = eligibilityDate(joiningDate, policy);
  if (!eligibility || today < eligibility) return 0;
  const eligibilityYear = Number(eligibility.slice(0, 4));
  if (eligibilityYear < year) return policy.paidDaysPerYear;
  if (eligibilityYear > year) return 0;
  const eligibleDays = inclusiveDays(eligibility, `${year}-12-31`);
  const daysInYear = inclusiveDays(`${year}-01-01`, `${year}-12-31`);
  return Math.floor((eligibleDays / daysInYear) * policy.paidDaysPerYear * 2) / 2;
}

/** Paid-balance days a request uses within one calendar year. */
export function paidDaysInYear(leave: Pick<LeaveLike, 'leaveType' | 'startDate' | 'endDate'>, year: number) {
  if (leave.leaveType === 'HALF_DAY') return Number(leave.startDate.slice(0, 4)) === year ? 0.5 : 0;
  if (leave.leaveType !== 'PAID') return 0;
  const start = leave.startDate > `${year}-01-01` ? leave.startDate : `${year}-01-01`;
  const end = leave.endDate < `${year}-12-31` ? leave.endDate : `${year}-12-31`;
  return end < start ? 0 : inclusiveDays(start, end);
}

/** Calendar years touched by a date range. */
export function yearsCovered(startDate: string, endDate: string) {
  const years: number[] = [];
  for (let y = Number(startDate.slice(0, 4)); y <= Number(endDate.slice(0, 4)); y++) years.push(y);
  return years;
}

/** True when two requests clash. Two half days on the same date only clash if they are the same half. */
export function overlaps(a: LeaveLike, b: LeaveLike) {
  if (a.startDate > b.endDate || b.startDate > a.endDate) return false;
  if (a.leaveType === 'HALF_DAY' && b.leaveType === 'HALF_DAY') return a.halfDayPortion === b.halfDayPortion;
  return true;
}

export type LeaveBalance = {
  year: number;
  joiningDate: string | null;
  eligibilityDate: string | null;
  isEligible: boolean;
  entitledDays: number;
  approvedPaidDays: number;
  pendingPaidDays: number;
  /** Same meaning as the UI: entitled minus approved. */
  remainingDays: number;
  /** Entitled minus approved minus pending: what a new request may still use. */
  availableToRequestDays: number;
  reason: string;
};

export function computeBalance(
  joiningDate: string | null,
  requests: LeaveLike[],
  year: number,
  today: string,
  policy = LEAVE_POLICY,
): LeaveBalance {
  const eligibility = eligibilityDate(joiningDate, policy);
  const isEligible = eligibility !== null && today >= eligibility;
  const entitledDays = entitlementForYear(joiningDate, year, today, policy);
  const sum = (status: string) =>
    requests.filter((r) => r.status === status).reduce((total, r) => total + paidDaysInYear(r, year), 0);
  const approvedPaidDays = sum('APPROVED');
  const pendingPaidDays = sum('PENDING');
  return {
    year,
    joiningDate,
    eligibilityDate: eligibility,
    isEligible,
    entitledDays,
    approvedPaidDays,
    pendingPaidDays,
    remainingDays: Math.max(0, entitledDays - approvedPaidDays),
    availableToRequestDays: Math.max(0, entitledDays - approvedPaidDays - pendingPaidDays),
    reason: !eligibility ? 'Joining date missing' : isEligible ? 'Probation complete' : 'Paid Leave available after probation',
  };
}
