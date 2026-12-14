import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkforceSummary, workforceReportCsv } from './hr-workforce-reports';

const employees = [
  { id: '1', employeeId: 'AWF-1', name: '=HYPERLINK("x")', status: 'ACTIVE', joiningDate: '2024-01-15', department: { id: 'd1', name: 'People, Ops' } },
  { id: '2', employeeId: 'AWF-2', name: 'Nina', status: 'INACTIVE', joiningDate: '2025-08-01', department: null },
  { id: '3', employeeId: 'AWF-3', name: 'On Leave', status: 'ON_LEAVE', joiningDate: '2026-01-01', department: { id: 'd1', name: 'People' } },
];

test('workforce summary counts current status, department, joining month, and tenure from actual rows', () => {
  const report = buildWorkforceSummary(employees, new Date('2026-06-20T00:00:00.000Z'));
  assert.deepEqual(report.headcount, { total: 3, active: 1, inactive: 1, onLeave: 1 });
  assert.deepEqual(report.departments, [{ id: 'd1', name: 'People, Ops', count: 2 }, { id: null, name: 'Unassigned', count: 1 }]);
  assert.equal(report.joinings.find((item) => item.month === '2026-01')?.count, 1);
  assert.deepEqual(report.tenure.reduce((sum, item) => sum + item.count, 0), 3);
});

test('workforce CSV escapes formula-like cells and quotes ordinary CSV delimiters', () => {
  const csv = workforceReportCsv(employees.map((employee) => ({ ...employee, tenureMonths: 1, attendanceRecords: 0, leaveRequests: 0 })));
  assert.match(csv, /'="?HYPERLINK/);
  assert.match(csv, /"People, Ops"/);
  assert.equal(csv.split('\r\n').length, 4);
});
