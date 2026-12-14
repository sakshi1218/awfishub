import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyAttendanceRows, attendanceCsv, summarizeMonthlyAttendance } from './attendance-monthly-report';

const employees = [
  { id: 'e1', employeeId: 'AWF-1', name: 'Asha, Rao', status: 'ACTIVE', department: { id: 'd1', name: 'People' } },
  { id: 'e2', employeeId: 'AWF-2', name: 'Ben', status: 'ACTIVE', department: null },
];
const records = [
  { id: 'a1', employeeId: 'e1', date: '2026-11-02', status: 'PRESENT', workHours: 8.5 },
  { id: 'a2', employeeId: 'e1', date: '2026-11-03', status: 'LATE', workHours: 7 },
  { id: 'a3', employeeId: 'e1', date: '2026-11-04', status: 'HALF_DAY', workHours: 4 },
  { id: 'a4', employeeId: 'e1', date: '2026-11-05', status: 'ABSENT', workHours: null },
  { id: 'a5', employeeId: 'e1', date: '2026-11-06', status: 'ON_LEAVE', workHours: null },
];

test('monthly attendance counts only recorded statuses and separates employees with no records', () => {
  const rows = buildMonthlyAttendanceRows(employees, records);
  assert.deepEqual(rows[0], {
    employeeId: 'AWF-1', name: 'Asha, Rao', department: 'People', recordedDays: 5,
    present: 1, absent: 1, late: 1, halfDay: 1, onLeave: 1, workHours: 19.5, noRecord: false,
  });
  assert.deepEqual(rows[1], {
    employeeId: 'AWF-2', name: 'Ben', department: 'Unassigned', recordedDays: 0,
    present: 0, absent: 0, late: 0, halfDay: 0, onLeave: 0, workHours: 0, noRecord: true,
  });
});

test('monthly attendance CSV escapes commas, quotes, newlines and exports only provided report rows', () => {
  const multilineEmployees = [{ ...employees[0], name: 'Asha, "Rao"\nTeam' }];
  const csv = attendanceCsv(buildMonthlyAttendanceRows(multilineEmployees, records).slice(0, 1));
  assert.match(csv, /"Asha, ""Rao""\nTeam"/);
  assert.match(csv, /Recorded days,Present,Absent,Late,Half-day,On leave,Work hours,No recorded attendance/);
  assert.equal(csv.split('\n').length, 3, 'the embedded newline remains quoted within the CSV cell');
});

test('organization monthly summary totals only recorded status values and hours', () => {
  assert.deepEqual(summarizeMonthlyAttendance(records), {
    records: 5, present: 1, absent: 1, late: 1, halfDay: 1, onLeave: 1, workHours: 19.5,
  });
});
