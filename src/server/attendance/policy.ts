/**
 * Attendance time rules. All "calendar day" decisions use the company
 * timezone, never the server's or browser's local timezone.
 */
import { COMPANY_TIME_ZONE, inclusiveDays, localDate, localMinutes } from '@/server/common/time';

export { inclusiveDays, localDate, localMinutes };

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
  timeZone: COMPANY_TIME_ZONE,
  lateAfter: null, // pending: office start time + grace period
  maxRangeDays: 93,
};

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

/** First and last calendar day of a "YYYY-MM" month. */
export function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
