export type LeaveType = 'Weekly Off' | 'Paid Leave' | 'Unpaid Leave' | 'Half Day';
export type HalfDayPortion = 'First Half' | 'Second Half';
export type LeaveStatus = 'Pending' | 'Approved' | 'Declined' | 'Cancelled';

export type LeaveRequest = {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  portion: HalfDayPortion | null;
  reason: string;
  status: LeaveStatus;
  submittedAt: string;
};

export const LEAVE_REQUESTS_STORAGE_KEY = 'officehub.leave.requests.v1';
export const LEAVE_REQUESTS_CHANGED_EVENT = 'officehub:leave-requests-changed';

const leaveTypes: LeaveType[] = ['Weekly Off', 'Paid Leave', 'Unpaid Leave', 'Half Day'];
const leaveStatuses: LeaveStatus[] = ['Pending', 'Approved', 'Declined', 'Cancelled'];
const halfDayPortions: HalfDayPortion[] = ['First Half', 'Second Half'];

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateRequests(value: unknown): LeaveRequest[] {
  if (!Array.isArray(value)) {
    throw new Error('Saved leave requests must be a list of records.');
  }

  return value.map((record, index) => {
    if (typeof record !== 'object' || record === null) {
      throw new Error(`Saved leave request ${index + 1} is invalid.`);
    }

    const item = record as Record<string, unknown>;
    const valid =
      typeof item.id === 'string' && Boolean(item.id.trim()) &&
      typeof item.employeeId === 'string' && Boolean(item.employeeId.trim()) &&
      typeof item.employeeName === 'string' && Boolean(item.employeeName.trim()) &&
      typeof item.leaveType === 'string' && leaveTypes.includes(item.leaveType as LeaveType) &&
      typeof item.startDate === 'string' && isValidDate(item.startDate) &&
      typeof item.endDate === 'string' && isValidDate(item.endDate) &&
      item.endDate >= item.startDate &&
      (item.leaveType === 'Half Day'
        ? item.startDate === item.endDate && halfDayPortions.includes(item.portion as HalfDayPortion)
        : item.portion === null) &&
      typeof item.reason === 'string' && Boolean(item.reason.trim()) &&
      typeof item.status === 'string' && leaveStatuses.includes(item.status as LeaveStatus) &&
      typeof item.submittedAt === 'string' && !Number.isNaN(Date.parse(item.submittedAt));

    if (!valid) {
      throw new Error(`Saved leave request ${index + 1} is invalid.`);
    }

    return item as LeaveRequest;
  });
}

export function readLeaveRequests(): LeaveRequest[] {
  if (typeof window === 'undefined') return [];
  const value = window.localStorage.getItem(LEAVE_REQUESTS_STORAGE_KEY);
  if (value === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Saved leave requests could not be parsed.');
  }
  return validateRequests(parsed);
}

export function writeLeaveRequests(requests: LeaveRequest[]) {
  if (typeof window === 'undefined') return;
  const validatedRequests = validateRequests(requests);
  window.localStorage.setItem(LEAVE_REQUESTS_STORAGE_KEY, JSON.stringify(validatedRequests));
  window.dispatchEvent(new CustomEvent(LEAVE_REQUESTS_CHANGED_EVENT));
}

export function getLeaveRequestDays(request: Pick<LeaveRequest, 'leaveType' | 'startDate' | 'endDate'>) {
  if (request.leaveType === 'Half Day') return 0.5;
  const start = new Date(`${request.startDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${request.endDate}T00:00:00.000Z`).getTime();
  return Math.floor((end - start) / 86400000) + 1;
}

export type PaidLeaveStatus = {
  year: number;
  joiningDate: string | null;
  eligibilityDate: string | null;
  isEligible: boolean;
  entitledDays: number;
  approvedPaidDays: number;
  pendingPaidDays: number;
  remainingDays: number;
  reason: string;
};

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

function toIsoDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

function addCalendarMonths(value: Date, months: number) {
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth();
  const day = value.getUTCDate();
  const targetMonthIndex = month + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
}

export function getProbationEligibilityDate(joiningDate: string | null | undefined) {
  const joining = parseIsoDate(joiningDate);
  return joining ? toIsoDate(addCalendarMonths(joining, 6)) : null;
}

function getDaysInRangeWithinYear(
  request: LeaveRequest,
  year: number
) {
  if (request.leaveType === 'Half Day') {
    return request.startDate.slice(0, 4) === String(year) ? 0.5 : 0;
  }
  if (request.leaveType !== 'Paid Leave') return 0;

  const yearStart = new Date(Date.UTC(year, 0, 1)).getTime();
  const yearEnd = new Date(Date.UTC(year, 11, 31)).getTime();
  const start = new Date(`${request.startDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${request.endDate}T00:00:00.000Z`).getTime();
  const overlapStart = Math.max(start, yearStart);
  const overlapEnd = Math.min(end, yearEnd);
  if (overlapEnd < overlapStart) return 0;
  return Math.floor((overlapEnd - overlapStart) / 86400000) + 1;
}

export function getPaidLeaveStatus(
  joiningDate: string | null | undefined,
  employeeId: string,
  requests: LeaveRequest[],
  referenceDate: Date = new Date()
): PaidLeaveStatus {
  const year = referenceDate.getFullYear();
  const joining = parseIsoDate(joiningDate);
  const eligibilityDate = getProbationEligibilityDate(joiningDate);
  const eligibility = parseIsoDate(eligibilityDate);

  if (!joining || !eligibility) {
    return {
      year,
      joiningDate: null,
      eligibilityDate: null,
      isEligible: false,
      entitledDays: 0,
      approvedPaidDays: 0,
      pendingPaidDays: 0,
      remainingDays: 0,
      reason: 'Joining date missing',
    };
  }

  const today = new Date(Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ));
  const isEligible = today >= eligibility;

  let entitledDays = 0;
  if (isEligible) {
    if (eligibility.getUTCFullYear() < year) {
      entitledDays = 16;
    } else if (eligibility.getUTCFullYear() === year) {
      const yearStart = Date.UTC(year, 0, 1);
      const yearEnd = Date.UTC(year, 11, 31);
      const eligibleStart = Math.max(eligibility.getTime(), yearStart);
      const eligibleEnd = yearEnd;
      if (eligibleEnd >= eligibleStart) {
        const eligibleCalendarDays = Math.floor((eligibleEnd - eligibleStart) / 86400000) + 1;
        const daysInYear = Math.round((yearEnd - yearStart) / 86400000) + 1;
        const exactEntitlement = eligibleCalendarDays / daysInYear * 16;
        entitledDays = Math.floor(exactEntitlement * 2) / 2;
      }
    }
  }

  const employeeRequests = requests.filter((request) => request.employeeId === employeeId);
  const approvedPaidDays = employeeRequests
    .filter((request) => request.status === 'Approved')
    .reduce((total, request) => total + getDaysInRangeWithinYear(request, year), 0);
  const pendingPaidDays = employeeRequests
    .filter((request) => request.status === 'Pending')
    .reduce((total, request) => total + getDaysInRangeWithinYear(request, year), 0);

  return {
    year,
    joiningDate: toIsoDate(joining),
    eligibilityDate,
    isEligible,
    entitledDays,
    approvedPaidDays,
    pendingPaidDays,
    remainingDays: isEligible ? Math.max(0, entitledDays - approvedPaidDays) : 0,
    reason: isEligible
      ? 'Probation complete'
      : today < eligibility
      ? 'Paid Leave available after probation'
      : 'Joining date missing',
  };
}
