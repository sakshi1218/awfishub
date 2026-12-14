export type DashboardAttendanceRecord = {
  date: string | Date;
  status: string;
  workHours: number | null;
};

export const EMPLOYEE_DASHBOARD_REFRESH_EVENT = 'awfishub:employee-dashboard-refresh';

export function getDashboardDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function getCorrectionEligibleDateKeys(today: string): string[] {
  const [year, month, day] = today.split('-').map(Number);
  const utcToday = Date.UTC(year, month - 1, day);
  return Array.from({ length: 8 }, (_, index) => {
    const date = new Date(utcToday + (index - 7) * 86_400_000);
    return `${date.getUTCFullYear().toString().padStart(4, '0')}-${(date.getUTCMonth() + 1).toString().padStart(2, '0')}-${date.getUTCDate().toString().padStart(2, '0')}`;
  });
}

export function classifyAttendanceRecord(status: string | null): string {
  if (status === null) return 'No attendance record';
  if (status === 'ABSENT') return 'Recorded absence';
  return `Recorded ${status.toLowerCase().replaceAll('_', ' ')}`;
}

export function getDashboardMonthRange(date: Date): { from: string; to: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const key = (value: Date) => {
    const yearText = value.getUTCFullYear().toString().padStart(4, '0');
    const monthText = (value.getUTCMonth() + 1).toString().padStart(2, '0');
    const dayText = value.getUTCDate().toString().padStart(2, '0');
    return `${yearText}-${monthText}-${dayText}`;
  };
  return {
    from: key(new Date(Date.UTC(year, month - 1, 1))),
    to: key(new Date(Date.UTC(year, month, 0))),
  };
}

export function summarizeEmployeeAttendance(records: DashboardAttendanceRecord[], month: string) {
  const monthRecords = records.filter((record) => {
    const date = typeof record.date === 'string' ? record.date : record.date.toISOString();
    return date.slice(0, 7) === month;
  });
  return {
    recordedDays: monthRecords.length,
    present: monthRecords.filter((record) => record.status === 'PRESENT').length,
    late: monthRecords.filter((record) => record.status === 'LATE').length,
    absent: monthRecords.filter((record) => record.status === 'ABSENT').length,
    halfDay: monthRecords.filter((record) => record.status === 'HALF_DAY').length,
    onLeave: monthRecords.filter((record) => record.status === 'ON_LEAVE').length,
    workHours: monthRecords.reduce((sum, record) => sum + (record.workHours ?? 0), 0),
  };
}
