import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyLeaveReport, leaveReportCsv } from './hr-leave-reports';

const employees = [
  { id: 'e1', employeeId: 'AWF-000001', name: 'Asha Rao', department: { id: 'd1', name: 'People' } },
  { id: 'e2', employeeId: 'AWF-000002', name: 'Dev Singh', department: null },
];
const requests = [
  { id: 'l1', leaveNumber: 'LV-1', employeeId: 'e1', leaveType: 'CASUAL', leaveTypeLabel: 'Casual Leave', halfDayPortion: null, startDate: '2026-01-30', endDate: '2026-02-02', totalDays: 4, status: 'APPROVED', reason: 'Family', employee: { id: 'e1', employeeId: 'AWF-000001', name: 'Asha Rao', departmentId: 'd1' } },
  { id: 'l2', leaveNumber: 'LV-2', employeeId: 'e1', leaveType: 'SICK', leaveTypeLabel: 'Sick Leave', halfDayPortion: 'FIRST_HALF', startDate: '2026-02-10', endDate: '2026-02-10', totalDays: 0.5, status: 'PENDING', reason: 'Appointment', employee: { id: 'e1', employeeId: 'AWF-000001', name: 'Asha Rao', departmentId: 'd1' } },
  { id: 'l3', leaveNumber: 'LV-3', employeeId: 'e2', leaveType: 'UNPAID', leaveTypeLabel: 'Unpaid Leave', halfDayPortion: null, startDate: '2026-02-28', endDate: '2026-03-02', totalDays: 3, status: 'REJECTED', reason: 'Travel', employee: { id: 'e2', employeeId: 'AWF-000002', name: 'Dev Singh', departmentId: null } },
  { id: 'l4', leaveNumber: 'LV-4', employeeId: 'e2', leaveType: 'CASUAL', leaveTypeLabel: 'Casual Leave', halfDayPortion: null, startDate: '2026-02-05', endDate: '2026-02-05', totalDays: 1, status: 'CANCELLED', reason: 'Changed plan', employee: { id: 'e2', employeeId: 'AWF-000002', name: 'Dev Singh', departmentId: null } },
];

test('monthly leave report clips cross-period requests and counts each request status', () => {
  const report = buildMonthlyLeaveReport(requests, employees, '2026-02');
  assert.equal(report.totalRequests, 4);
  assert.deepEqual(report.statusCounts, { APPROVED: 1, PENDING: 1, REJECTED: 1, CANCELLED: 1 });
  assert.equal(report.approvedDays, 2);
  assert.equal(report.items.find((row) => row.id === 'l1')?.daysInPeriod, 2);
  assert.equal(report.items.find((row) => row.id === 'l3')?.daysInPeriod, 1);
  assert.equal(report.byEmployee.find((row) => row.key === 'e1')?.approvedDays, 2);
  assert.equal(report.byDepartment.find((row) => row.label === 'Unassigned')?.requestCount, 2);
});

test('half-day duration is retained within the selected reporting period', () => {
  const report = buildMonthlyLeaveReport(requests, employees, '2026-02');
  assert.equal(report.items.find((row) => row.id === 'l2')?.daysInPeriod, 0.5);
});

test('report filters apply before summaries and CSV uses all matching rows', () => {
  const report = buildMonthlyLeaveReport(requests, employees, '2026-02', { search: 'asha', departmentId: 'd1', leaveType: 'CASUAL', status: 'APPROVED' });
  assert.equal(report.totalRequests, 1);
  assert.equal(report.approvedDays, 2);
  const csv = leaveReportCsv(report.items);
  assert.match(csv, /LV-1/);
  assert.doesNotMatch(csv, /LV-2|LV-3|LV-4/);
});

test('CSV safely quotes delimiters, line breaks and spreadsheet formulas', () => {
  const csv = leaveReportCsv([{ leaveNumber: 'LV-5', employee: { name: 'Asha, Rao' }, employeeId: 'AWF-000001', department: 'People', leaveTypeLabel: 'Casual Leave', reason: '=cmd|\nnext', leaveType: 'CASUAL', startDate: '2026-02-01', endDate: '2026-02-01', status: 'APPROVED', daysInPeriod: 1 } as never]);
  assert.match(csv, /"Asha, Rao"/);
  assert.match(csv, /"'=cmd\|\nnext"/);
});
