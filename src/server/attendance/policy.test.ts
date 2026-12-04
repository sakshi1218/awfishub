import { describe, expect, it } from 'vitest';
import { ATTENDANCE_POLICY, inclusiveDays, isLate, localDate, monthRange, workedMinutes } from './policy';

const IST = 'Asia/Kolkata';

describe('attendance policy', () => {
  it('uses Asia/Kolkata as the company timezone', () => {
    expect(ATTENDANCE_POLICY.timeZone).toBe(IST);
    expect(ATTENDANCE_POLICY.lateAfter).toBeNull();
  });

  it('assigns instants to the India calendar day (UTC+05:30 boundary)', () => {
    expect(localDate(new Date('2026-12-04T18:29:59Z'), IST)).toBe('2026-12-04'); // 23:59:59 IST
    expect(localDate(new Date('2026-12-04T18:30:00Z'), IST)).toBe('2026-12-05'); // 00:00 IST next day
    expect(localDate(new Date('2026-12-03T20:00:00Z'), IST)).toBe('2026-12-04'); // 01:30 IST
  });

  it('never marks late when late tracking is disabled', () => {
    expect(isLate(new Date('2026-12-04T10:00:00Z'), { ...ATTENDANCE_POLICY, lateAfter: null })).toBe(false);
  });

  it('marks late strictly after the configured local time', () => {
    const policy = { ...ATTENDANCE_POLICY, lateAfter: '09:30' };
    expect(isLate(new Date('2026-12-04T04:00:00Z'), policy)).toBe(false); // 09:30 IST exactly
    expect(isLate(new Date('2026-12-04T04:01:00Z'), policy)).toBe(true); // 09:31 IST
  });

  it('computes worked minutes and never returns negatives', () => {
    expect(workedMinutes(new Date('2026-12-04T03:30:00Z'), new Date('2026-12-04T12:00:00Z'))).toBe(510);
    expect(workedMinutes(new Date('2026-12-04T12:00:00Z'), new Date('2026-12-04T03:30:00Z'))).toBe(0);
    expect(workedMinutes(null, new Date())).toBeNull();
  });

  it('computes inclusive day spans and month ranges (incl. leap years)', () => {
    expect(inclusiveDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(inclusiveDays('2026-12-01', '2026-12-31')).toBe(31);
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});
