import { describe, expect, it } from 'vitest';
import { computeBalance, eligibilityDate, entitlementForYear, overlaps, paidDaysInYear, requestDays, yearsCovered } from './policy';

const leave = (leaveType: string, startDate: string, endDate: string, status = 'APPROVED', halfDayPortion: string | null = null) => ({
  leaveType,
  startDate,
  endDate,
  status,
  halfDayPortion,
});

describe('leave policy A', () => {
  it('adds 6 calendar months of probation, clamping to month end', () => {
    expect(eligibilityDate('2026-01-15')).toBe('2026-07-15');
    expect(eligibilityDate('2025-08-31')).toBe('2026-02-28');
    expect(eligibilityDate(null)).toBeNull();
  });

  it('grants 16 days in years after probation ended', () => {
    expect(entitlementForYear('2024-01-15', 2026, '2026-12-04')).toBe(16);
  });

  it('pro-rates the probation year, rounded down to half days', () => {
    // Joined 2025-12-01 -> eligible 2026-06-01; 214 of 365 days -> 9.38 -> 9
    expect(entitlementForYear('2025-12-01', 2026, '2026-12-04')).toBe(9);
    // Joined 2026-01-20 -> eligible 2026-07-20; 165/365*16 = 7.23 -> 7
    expect(entitlementForYear('2026-01-20', 2026, '2026-12-04')).toBe(7);
  });

  it('grants nothing before probation ends or without a joining date', () => {
    expect(entitlementForYear('2026-10-01', 2026, '2026-12-04')).toBe(0);
    expect(entitlementForYear(null, 2026, '2026-12-04')).toBe(0);
  });

  it('counts paid days per calendar year (half day = 0.5, unpaid/weekly off = 0)', () => {
    expect(paidDaysInYear(leave('PAID', '2026-12-30', '2027-01-02'), 2026)).toBe(2);
    expect(paidDaysInYear(leave('PAID', '2026-12-30', '2027-01-02'), 2027)).toBe(2);
    expect(paidDaysInYear(leave('HALF_DAY', '2026-12-10', '2026-12-10'), 2026)).toBe(0.5);
    expect(paidDaysInYear(leave('UNPAID', '2026-12-10', '2026-12-12'), 2026)).toBe(0);
    expect(paidDaysInYear(leave('WEEKLY_OFF', '2026-12-10', '2026-12-10'), 2026)).toBe(0);
    expect(yearsCovered('2026-12-30', '2027-01-02')).toEqual([2026, 2027]);
  });

  it('computes request length', () => {
    expect(requestDays('HALF_DAY', '2026-12-10', '2026-12-10')).toBe(0.5);
    expect(requestDays('PAID', '2026-12-10', '2026-12-12')).toBe(3);
  });

  it('detects overlaps, allowing first + second half on the same day', () => {
    expect(overlaps(leave('PAID', '2026-12-10', '2026-12-12'), leave('UNPAID', '2026-12-12', '2026-12-15'))).toBe(true);
    expect(overlaps(leave('PAID', '2026-12-10', '2026-12-12'), leave('PAID', '2026-12-13', '2026-12-15'))).toBe(false);
    const first = leave('HALF_DAY', '2026-12-10', '2026-12-10', 'PENDING', 'FIRST_HALF');
    const second = leave('HALF_DAY', '2026-12-10', '2026-12-10', 'PENDING', 'SECOND_HALF');
    expect(overlaps(first, second)).toBe(false);
    expect(overlaps(first, { ...first })).toBe(true);
    expect(overlaps(first, leave('PAID', '2026-12-10', '2026-12-10'))).toBe(true);
  });

  it('computes a balance like the UI (remaining) plus what can still be requested', () => {
    const balance = computeBalance(
      '2024-01-15',
      [leave('PAID', '2026-03-02', '2026-03-06'), leave('HALF_DAY', '2026-04-01', '2026-04-01'), leave('PAID', '2026-12-21', '2026-12-22', 'PENDING')],
      2026,
      '2026-12-04',
    );
    expect(balance).toMatchObject({
      isEligible: true,
      eligibilityDate: '2024-07-15',
      entitledDays: 16,
      approvedPaidDays: 5.5,
      pendingPaidDays: 2,
      remainingDays: 10.5,
      availableToRequestDays: 8.5,
      reason: 'Probation complete',
    });
  });
});
