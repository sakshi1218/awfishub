import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyAttendanceRecord, getCorrectionEligibleDateKeys, getDashboardDateKey, getDashboardMonthRange, summarizeEmployeeAttendance } from './employee-dashboard';

test('dashboard month range uses the selected month boundaries', () => {
  assert.deepEqual(getDashboardMonthRange(new Date('2026-12-13T10:00:00Z')), {
    from: '2026-12-01',
    to: '2026-12-31',
  });
});

test('dashboard month range follows the India work date near UTC month boundaries', () => {
  assert.deepEqual(getDashboardMonthRange(new Date('2026-11-30T20:00:00Z')), {
    from: '2026-12-01',
    to: '2026-12-31',
  });
});

test('attendance summary counts only recorded own-month rows and sums recorded hours', () => {
  const result = summarizeEmployeeAttendance([
    { date: '2026-12-01', status: 'PRESENT', workHours: 8 },
    { date: '2026-12-03', status: 'LATE', workHours: 7.5 },
    { date: '2026-11-30', status: 'PRESENT', workHours: 8 },
    { date: '2026-12-09', status: 'ABSENT', workHours: null },
  ], '2026-12');

  assert.deepEqual(result, { recordedDays: 3, present: 1, late: 1, absent: 1, halfDay: 0, onLeave: 0, workHours: 15.5 });
});

test('India date key and correction window include today and only the previous seven calendar dates', () => {
  assert.equal(getDashboardDateKey(new Date('2026-11-30T20:00:00Z')), '2026-12-01');
  assert.deepEqual(getCorrectionEligibleDateKeys('2026-12-13'), [
    '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09',
    '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
  ]);
});

test('attendance rows distinguish a missing record from a recorded absence', () => {
  assert.equal(classifyAttendanceRecord(null), 'No attendance record');
  assert.equal(classifyAttendanceRecord('ABSENT'), 'Recorded absence');
  assert.equal(classifyAttendanceRecord('PRESENT'), 'Recorded present');
});
