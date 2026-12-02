export type OfficeAttendanceRecord = {
  employeeId: string;
  employeeName: string;
  date: string;
  checkInTime: string;
};

export const OFFICE_ATTENDANCE_STORAGE_KEY = 'officehub.attendance.records.v1';
export const OFFICE_ATTENDANCE_CHANGED_EVENT = 'officehub:attendance-changed';

export function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalCheckInTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateOfficeAttendanceRecords(value: unknown): OfficeAttendanceRecord[] {
  if (!Array.isArray(value)) {
    throw new Error('Saved attendance data must be a list of records.');
  }

  const records = value.map((record, index) => {
    if (typeof record !== 'object' || record === null) {
      throw new Error(`Saved attendance record ${index + 1} is invalid.`);
    }

    const item = record as Record<string, unknown>;
    const { employeeId, employeeName, date, checkInTime } = item;
    if (
      typeof employeeId !== 'string' ||
      !employeeId.trim() ||
      typeof employeeName !== 'string' ||
      !employeeName.trim() ||
      typeof date !== 'string' ||
      !isValidDate(date) ||
      typeof checkInTime !== 'string' ||
      !checkInTime.trim()
    ) {
      throw new Error(`Saved attendance record ${index + 1} is invalid.`);
    }

    return {
      employeeId,
      employeeName,
      date,
      checkInTime,
    };
  });

  return records;
}

export function readOfficeAttendanceRecords(): OfficeAttendanceRecord[] {
  if (typeof window === 'undefined') return [];
  const value = window.localStorage.getItem(OFFICE_ATTENDANCE_STORAGE_KEY);
  if (value === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Saved attendance data could not be parsed.');
  }
  return validateOfficeAttendanceRecords(parsed);
}

export function writeOfficeAttendanceRecords(records: OfficeAttendanceRecord[]) {
  if (typeof window === 'undefined') return;
  const validatedRecords = validateOfficeAttendanceRecords(records);
  window.localStorage.setItem(OFFICE_ATTENDANCE_STORAGE_KEY, JSON.stringify(validatedRecords));
  window.dispatchEvent(new CustomEvent(OFFICE_ATTENDANCE_CHANGED_EVENT));
}

export function setEmployeePresent(employee: { id: string; name: string }, present: boolean) {
  const date = getLocalDateKey();
  const records = readOfficeAttendanceRecords();
  const withoutToday = records.filter(
    (record) => !(record.employeeId === employee.id && record.date === date)
  );
  const next = present
    ? [
        ...withoutToday,
        {
          employeeId: employee.id,
          employeeName: employee.name,
          date,
          checkInTime: getLocalCheckInTime(),
        },
      ]
    : withoutToday;
  writeOfficeAttendanceRecords(next);
}
