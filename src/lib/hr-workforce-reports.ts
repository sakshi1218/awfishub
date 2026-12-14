export type WorkforceEmployee = {
  id: string;
  employeeId: string;
  name: string;
  status: string;
  joiningDate: string;
  department: { id: string; name: string } | null;
  tenureMonths?: number;
  attendanceRecords?: number;
  leaveRequests?: number;
};

export type WorkforceSummary = {
  headcount: { total: number; active: number; inactive: number; onLeave: number };
  departments: Array<{ id: string | null; name: string; count: number }>;
  joinings: Array<{ month: string; count: number }>;
  tenure: Array<{ band: string; count: number }>;
};

export function tenureMonths(joiningDate: Date | string, asOf: Date): number {
  const joined = new Date(joiningDate);
  let months = Math.max(0, (asOf.getUTCFullYear() - joined.getUTCFullYear()) * 12 + asOf.getUTCMonth() - joined.getUTCMonth());
  if (asOf.getUTCDate() < joined.getUTCDate()) months = Math.max(0, months - 1);
  return months;
}

export function buildWorkforceSummary(employees: WorkforceEmployee[], asOf: Date): WorkforceSummary {
  const departmentCounts = new Map<string, { id: string | null; name: string; count: number }>();
  const joiningCounts = new Map<string, number>();
  const tenure = [
    { band: '< 1 year', count: 0 }, { band: '1–2 years', count: 0 },
    { band: '3–5 years', count: 0 }, { band: '6+ years', count: 0 },
  ];
  let active = 0; let inactive = 0; let onLeave = 0;
  for (const employee of employees) {
    if (employee.status === 'ACTIVE') active++;
    else if (employee.status === 'INACTIVE') inactive++;
    else if (employee.status === 'ON_LEAVE') onLeave++;
    const department = employee.department;
    const key = department?.id ?? '__unassigned';
    const group = departmentCounts.get(key) ?? { id: department?.id ?? null, name: department?.name ?? 'Unassigned', count: 0 };
    group.count++;
    departmentCounts.set(key, group);
    const joined = new Date(employee.joiningDate);
    const month = `${joined.getUTCFullYear()}-${String(joined.getUTCMonth() + 1).padStart(2, '0')}`;
    joiningCounts.set(month, (joiningCounts.get(month) ?? 0) + 1);
    const years = tenureMonths(joined, asOf) / 12;
    tenure[years < 1 ? 0 : years < 3 ? 1 : years < 6 ? 2 : 3].count++;
  }
  return {
    headcount: { total: employees.length, active, inactive, onLeave },
    departments: Array.from(departmentCounts.values()).sort((a, b) => a.name.localeCompare(b.name)),
    joinings: Array.from(joiningCounts, ([month, count]) => ({ month, count })).sort((a, b) => a.month.localeCompare(b.month)),
    tenure,
  };
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function workforceReportCsv(employees: WorkforceEmployee[]): string {
  const headings = ['Employee ID', 'Employee', 'Department', 'Status', 'Joining date', 'Tenure months', 'Recorded attendance', 'Leave requests'];
  const rows = employees.map((employee) => [employee.employeeId, employee.name, employee.department?.name ?? 'Unassigned', employee.status, employee.joiningDate.slice(0, 10), employee.tenureMonths ?? '', employee.attendanceRecords ?? '', employee.leaveRequests ?? '']);
  return [headings, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}
