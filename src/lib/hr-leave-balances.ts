import { getPaidLeaveStatus, type LeaveRequest } from './leave';

export const HR_BALANCE_LEAVE_TYPES = ['CASUAL', 'SICK', 'PRIVILEGE', 'UNPAID'] as const;
export type HrBalanceLeaveType = (typeof HR_BALANCE_LEAVE_TYPES)[number];

export type HrBalanceEmployee = {
  id: string;
  employeeId: string;
  name: string;
  status: string;
  joiningDate?: string | null;
  department: { id: string; name: string } | null;
};

export type HrBalanceRequest = {
  employeeId: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  halfDayPortion: string | null;
  totalDays: number;
  status: string;
};

export type HrLeaveBalanceRow = {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  leaveType: HrBalanceLeaveType;
  allocatedDays: number | null;
  approvedDays: number;
  pendingDays: number;
  remainingDays: number | null;
  allocationState: 'CONFIGURED' | 'UNCONFIGURED' | 'JOINING_DATE_REQUIRED' | 'PROBATION';
};

const roundDays = (value: number) => Math.round(value * 100) / 100;

function daysInSelectedYear(request: HrBalanceRequest, year: number): number {
  if (request.halfDayPortion) return request.startDate.startsWith(`${year}-`) ? 0.5 : 0;
  const start = new Date(`${request.startDate}T00:00:00Z`).getTime();
  const end = new Date(`${request.endDate}T00:00:00Z`).getTime();
  const yearStart = Date.UTC(year, 0, 1);
  const yearEnd = Date.UTC(year, 11, 31);
  const overlapStart = Math.max(start, yearStart);
  const overlapEnd = Math.min(end, yearEnd);
  return overlapEnd < overlapStart ? 0 : Math.floor((overlapEnd - overlapStart) / 86_400_000) + 1;
}

function toExistingPaidLeaveRequests(requests: HrBalanceRequest[]): LeaveRequest[] {
  return requests.map((request, index) => ({
    id: `hr-balance-${index}`,
    employeeId: request.employeeId,
    employeeName: '',
    leaveType: request.leaveType === 'PRIVILEGE'
      ? request.halfDayPortion ? 'Half Day' : 'Paid Leave'
      : 'Unpaid Leave',
    startDate: request.startDate,
    endDate: request.endDate,
    portion: request.halfDayPortion === 'FIRST_HALF' ? 'First Half' : request.halfDayPortion === 'SECOND_HALF' ? 'Second Half' : null,
    reason: '',
    status: request.status === 'APPROVED' ? 'Approved' : request.status === 'PENDING' ? 'Pending' : request.status === 'REJECTED' ? 'Declined' : 'Cancelled',
    submittedAt: new Date(0).toISOString(),
  }));
}

/**
 * Computes request usage from scoped database rows. Only PRIVILEGE has the existing paid-leave allocation rule;
 * other leave types expose recorded usage but keep allocation and remaining unconfigured.
 */
export function buildHrLeaveBalances(employees: HrBalanceEmployee[], requests: HrBalanceRequest[], year: number): HrLeaveBalanceRow[] {
  const existingPolicyRequests = toExistingPaidLeaveRequests(requests);
  const yearEnd = new Date(year, 11, 31, 12, 0, 0);
  return employees.flatMap((employee) => {
    const employeeRequests = requests.filter((request) => request.employeeId === employee.id);
    const paidPolicy = getPaidLeaveStatus(employee.joiningDate, employee.id, existingPolicyRequests, yearEnd);
    const allocationState: HrLeaveBalanceRow['allocationState'] = paidPolicy.isEligible
      ? 'CONFIGURED'
      : !employee.joiningDate ? 'JOINING_DATE_REQUIRED' : 'PROBATION';
    return HR_BALANCE_LEAVE_TYPES.map((leaveType) => {
      const usage = (status: 'APPROVED' | 'PENDING') => roundDays(employeeRequests
        .filter((request) => request.leaveType === leaveType && request.status === status)
        .reduce((total, request) => total + daysInSelectedYear(request, year), 0));
      const approvedDays = usage('APPROVED');
      const pendingDays = usage('PENDING');
      const isPaidPolicyType = leaveType === 'PRIVILEGE';
      const configured = isPaidPolicyType && paidPolicy.isEligible;
      return {
        employeeId: employee.id,
        employeeCode: employee.employeeId,
        employeeName: employee.name,
        department: employee.department?.name ?? 'Unassigned',
        leaveType,
        allocatedDays: configured ? paidPolicy.entitledDays : null,
        approvedDays,
        pendingDays,
        remainingDays: configured ? paidPolicy.remainingDays : null,
        allocationState: isPaidPolicyType ? allocationState : 'UNCONFIGURED',
      };
    });
  });
}
