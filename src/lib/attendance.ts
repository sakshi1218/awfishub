export type OfficeAttendanceRecord = {
  employeeId: string;
  employeeName: string;
  date: string;
  checkInTime: string;
  checkOutTime?: string;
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
    const { employeeId, employeeName, date, checkInTime, checkOutTime } = item;
    if (
      typeof employeeId !== 'string' ||
      !employeeId.trim() ||
      typeof employeeName !== 'string' ||
      !employeeName.trim() ||
      typeof date !== 'string' ||
      !isValidDate(date) ||
      typeof checkInTime !== 'string' ||
      !checkInTime.trim() ||
      (checkOutTime !== undefined && (typeof checkOutTime !== 'string' || !checkOutTime.trim()))
    ) {
      throw new Error(`Saved attendance record ${index + 1} is invalid.`);
    }

    return {
      employeeId,
      employeeName,
      date,
      checkInTime,
      ...(typeof checkOutTime === 'string' ? { checkOutTime } : {}),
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

export function setEmployeeCheckedOut(employeeId: string) {
  const date = getLocalDateKey();
  const records = readOfficeAttendanceRecords();
  const todayRecord = records.find((record) => record.employeeId === employeeId && record.date === date);
  if (!todayRecord) throw new Error('Check in before checking out.');
  if (todayRecord.checkOutTime) throw new Error('You have already checked out today.');

  writeOfficeAttendanceRecords(
    records.map((record) =>
      record === todayRecord ? { ...record, checkOutTime: getLocalCheckInTime() } : record
    )
  );
}

function getMinutesFromTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(value.trim());
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (minutes > 59 || hours > (meridiem ? 12 : 23) || (meridiem && hours < 1)) return null;
  if (meridiem) {
    hours %= 12;
    if (meridiem === 'PM') hours += 12;
  }
  return hours * 60 + minutes;
}

export function getWorkingDuration(checkInTime: string, checkOutTime: string) {
  const checkIn = getMinutesFromTime(checkInTime);
  const checkOut = getMinutesFromTime(checkOutTime);
  if (checkIn === null || checkOut === null) return null;

  let durationMinutes = checkOut - checkIn;
  if (durationMinutes < 0) durationMinutes += 24 * 60;
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '']
    .filter(Boolean)
    .join(' ') || '0m';
}
