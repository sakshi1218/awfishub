/**
 * Attendance time rules. All "calendar day" decisions use the company
 * timezone, never the server's or browser's local timezone.
 */
export type AttendancePolicy = {
  /** IANA timezone used to decide which calendar day an instant belongs to. */
  timeZone: string;
  /**
   * Local time ("HH:mm") after which a check-in counts as LATE.
   * null = late tracking disabled (no approved office start time yet).
   */
  lateAfter: string | null;
  /** Maximum number of days a history query may cover. */
  maxRangeDays: number;
};

export const ATTENDANCE_POLICY: AttendancePolicy = {
  timeZone: 'Asia/Kolkata', // confirmed by the user on 2026-12-04
  lateAfter: null, // pending: office start time + grace period
  maxRangeDays: 93,
};

function parts(instant: Date, timeZone: string) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => formatted.find((p) => p.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute')) };
}

/** Calendar date ("YYYY-MM-DD") of an instant in the given timezone. */
export function localDate(instant: Date, timeZone: string) {
  return parts(instant, timeZone).date;
}

/** Minutes since local midnight of an instant in the given timezone. */
export function localMinutes(instant: Date, timeZone: string) {
  const { hour, minute } = parts(instant, timeZone);
  return hour * 60 + minute;
}

export function isLate(checkIn: Date, policy: AttendancePolicy) {
  if (!policy.lateAfter) return false;
  const [h, m] = policy.lateAfter.split(':').map(Number);
  return localMinutes(checkIn, policy.timeZone) > h * 60 + m;
}

/** Whole minutes between two instants (never negative). */
export function workedMinutes(checkIn: Date | null, checkOut: Date | null) {
  if (!checkIn || !checkOut) return null;
  return Math.max(0, Math.floor((checkOut.getTime() - checkIn.getTime()) / 60000));
}

/** Number of calendar days from `from` to `to`, inclusive ("YYYY-MM-DD" inputs). */
export function inclusiveDays(from: string, to: string) {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86400000) + 1;
}

/** First and last calendar day of a "YYYY-MM" month. */
export function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
