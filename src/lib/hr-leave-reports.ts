export const LEAVE_REPORT_STATUSES = ['APPROVED', 'PENDING', 'REJECTED', 'CANCELLED'] as const;
export type LeaveReportStatus = (typeof LEAVE_REPORT_STATUSES)[number];

export type LeaveReportEmployee = {
  id: string;
  employeeId: string;
  name: string;
  department: { id: string; name: string } | null;
};
export type LeaveReportRequest = {
  id: string;
  leaveNumber: string;
  employeeId: string;
  leaveType: string;
  leaveTypeLabel: string;
  halfDayPortion: string | null;
  startDate: string;
  endDate: string;
  totalDays: number;
  status: string;
  reason: string;
  employee: { id: string; employeeId: string; name: string; departmentId: string | null };
};
export type LeaveReportFilters = { search?: string; departmentId?: string; leaveType?: string; status?: string };
export type MonthlyLeaveReportItem = LeaveReportRequest & { department: string; daysInPeriod: number };
export type LeaveStatusCounts = Record<LeaveReportStatus, number>;
export type LeaveReportGroup = { key: string; label: string; requestCount: number; approvedDays: number; statusCounts: LeaveStatusCounts };
export type MonthlyLeaveReport = {
  month: string;
  totalRequests: number;
  approvedDays: number;
  statusCounts: LeaveStatusCounts;
  items: MonthlyLeaveReportItem[];
  byEmployee: LeaveReportGroup[];
  byDepartment: LeaveReportGroup[];
  byLeaveType: LeaveReportGroup[];
};

const emptyCounts = (): LeaveStatusCounts => ({ APPROVED: 0, PENDING: 0, REJECTED: 0, CANCELLED: 0 });
const roundDays = (days: number) => Math.round(days * 100) / 100;

/** Calendar-day duration follows the existing leave request rule; no configured holiday deduction is applied. */
export function durationWithinMonth(request: Pick<LeaveReportRequest, 'startDate' | 'endDate' | 'halfDayPortion'>, month: string): number {
  const [year, monthNumber] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const monthEnd = `${year}-${String(monthNumber).padStart(2, '0')}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, '0')}`;
  if (request.endDate < monthStart || request.startDate > monthEnd) return 0;
  if (request.halfDayPortion) return request.startDate >= monthStart && request.startDate <= monthEnd ? 0.5 : 0;
  const start = request.startDate < monthStart ? monthStart : request.startDate;
  const end = request.endDate > monthEnd ? monthEnd : request.endDate;
  return roundDays((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1);
}

function addGroup(map: Map<string, LeaveReportGroup>, key: string, label: string, row: MonthlyLeaveReportItem) {
  let group = map.get(key);
  if (!group) {
    group = { key, label, requestCount: 0, approvedDays: 0, statusCounts: emptyCounts() };
    map.set(key, group);
  }
  group.requestCount += 1;
  if ((LEAVE_REPORT_STATUSES as readonly string[]).includes(row.status)) group.statusCounts[row.status as LeaveReportStatus] += 1;
  if (row.status === 'APPROVED') group.approvedDays = roundDays(group.approvedDays + row.daysInPeriod);
}

export function buildMonthlyLeaveReport(
  requests: LeaveReportRequest[],
  employees: LeaveReportEmployee[],
  month: string,
  filters: LeaveReportFilters = {},
): MonthlyLeaveReport {
  const byId = new Map(employees.map((employee) => [employee.id, employee]));
  const needle = filters.search?.trim().toLocaleLowerCase() ?? '';
  const employeeRows = requests.filter((request) => {
    const employee = byId.get(request.employeeId);
    const departmentId = request.employee.departmentId ?? employee?.department?.id ?? null;
    const matchesSearch = !needle || `${request.employee.name} ${request.employee.employeeId} ${request.leaveNumber} ${request.reason}`.toLocaleLowerCase().includes(needle);
    return durationWithinMonth(request, month) > 0
      && matchesSearch
      && (!filters.departmentId || (filters.departmentId === '__unassigned' ? !departmentId : departmentId === filters.departmentId))
      && (!filters.leaveType || request.leaveType === filters.leaveType)
      && (!filters.status || request.status === filters.status);
  });

  const statusCounts = emptyCounts();
  const employeeGroups = new Map<string, LeaveReportGroup>();
  const departmentGroups = new Map<string, LeaveReportGroup>();
  const typeGroups = new Map<string, LeaveReportGroup>();
  const items = employeeRows.map((request): MonthlyLeaveReportItem => {
    const employee = byId.get(request.employeeId);
    const departmentId = request.employee.departmentId ?? employee?.department?.id ?? null;
    const department = employee?.department?.name ?? 'Unassigned';
    const row = { ...request, department, daysInPeriod: durationWithinMonth(request, month) };
    if ((LEAVE_REPORT_STATUSES as readonly string[]).includes(row.status)) statusCounts[row.status as LeaveReportStatus] += 1;
    addGroup(employeeGroups, row.employeeId, row.employee.name, row);
    addGroup(departmentGroups, departmentId ?? 'unassigned', department, row);
    addGroup(typeGroups, row.leaveType, row.leaveTypeLabel, row);
    return row;
  }).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.employee.name.localeCompare(b.employee.name) || a.leaveNumber.localeCompare(b.leaveNumber));

  const groups = (map: Map<string, LeaveReportGroup>) => Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  return {
    month,
    totalRequests: items.length,
    approvedDays: roundDays(items.filter((item) => item.status === 'APPROVED').reduce((sum, item) => sum + item.daysInPeriod, 0)),
    statusCounts,
    items,
    byEmployee: groups(employeeGroups),
    byDepartment: groups(departmentGroups),
    byLeaveType: groups(typeGroups),
  };
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Exports every item in the already scope-authorized report, independent of visible pagination. */
export function leaveReportCsv(items: MonthlyLeaveReportItem[]): string {
  const columns: (keyof MonthlyLeaveReportItem | 'department')[] = [
    'leaveNumber', 'employee', 'employeeId', 'department', 'leaveTypeLabel', 'startDate', 'endDate', 'daysInPeriod', 'status', 'reason',
  ];
  const headings = ['Leave number', 'Employee', 'Employee ID', 'Department', 'Leave type', 'Start date', 'End date', 'Days in selected month', 'Status', 'Reason'];
  const rows = items.map((item) => columns.map((column) => column === 'employee' ? csvCell(item.employee.name) : csvCell(item[column])).join(','));
  return [headings.map(csvCell).join(','), ...rows].join('\r\n');
}
