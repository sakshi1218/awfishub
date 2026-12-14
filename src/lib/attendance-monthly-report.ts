export type MonthlyEmployee = {
  id: string;
  employeeId: string;
  name: string;
  status: string;
  department: { id: string; name: string } | null;
};

export type MonthlyAttendanceRecord = {
  id: string;
  employeeId: string;
  date: string;
  status: string;
  workHours: number | null;
};

export type MonthlyAttendanceRow = {
  employeeId: string;
  name: string;
  department: string;
  recordedDays: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  onLeave: number;
  workHours: number;
  noRecord: boolean;
};

export type MonthlyAttendanceSummary = {
  records: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  onLeave: number;
  workHours: number;
};

export function summarizeMonthlyAttendance(records: MonthlyAttendanceRecord[]): MonthlyAttendanceSummary {
  const sum = (status: string) => records.filter((record) => record.status === status).length;
  const workHours = records.reduce((total, record) => total + (typeof record.workHours === 'number' && Number.isFinite(record.workHours) ? record.workHours : 0), 0);
  return {
    records: records.length,
    present: sum('PRESENT'),
    absent: sum('ABSENT'),
    late: sum('LATE'),
    halfDay: sum('HALF_DAY'),
    onLeave: sum('ON_LEAVE'),
    workHours: Math.round(workHours * 100) / 100,
  };
}

export function buildMonthlyAttendanceRows(
  employees: MonthlyEmployee[],
  records: MonthlyAttendanceRecord[],
): MonthlyAttendanceRow[] {
  const byEmployee = new Map<string, MonthlyAttendanceRecord[]>();
  for (const record of records) {
    const current = byEmployee.get(record.employeeId) ?? [];
    current.push(record);
    byEmployee.set(record.employeeId, current);
  }
  return employees.map((employee) => {
    const rows = byEmployee.get(employee.id) ?? [];
    const count = (status: string) => rows.filter((row) => row.status === status).length;
    const workHours = rows.reduce((sum, row) => sum + (typeof row.workHours === 'number' && Number.isFinite(row.workHours) ? row.workHours : 0), 0);
    return {
      employeeId: employee.employeeId,
      name: employee.name,
      department: employee.department?.name ?? 'Unassigned',
      recordedDays: rows.length,
      present: count('PRESENT'),
      absent: count('ABSENT'),
      late: count('LATE'),
      halfDay: count('HALF_DAY'),
      onLeave: count('ON_LEAVE'),
      workHours: Math.round(workHours * 100) / 100,
      noRecord: rows.length === 0,
    };
  });
}

function csvCell(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function attendanceCsv(rows: MonthlyAttendanceRow[]): string {
  const header = ['Employee ID', 'Employee', 'Department', 'Recorded days', 'Present', 'Absent', 'Late', 'Half-day', 'On leave', 'Work hours', 'No recorded attendance'];
  const body = rows.map((row) => [row.employeeId, row.name, row.department, row.recordedDays, row.present, row.absent, row.late, row.halfDay, row.onLeave, row.workHours.toFixed(2), row.noRecord ? 'Yes' : 'No']);
  return [header, ...body].map((line) => line.map(csvCell).join(',')).join('\r\n');
}
