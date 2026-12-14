import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHrLeaveBalances } from './hr-leave-balances';

const employees = [
  { id: 'e1', employeeId: 'AWF-1', name: 'Asha', status: 'ACTIVE', joiningDate: '2020-01-01', department: { id: 'd1', name: 'People' } },
  { id: 'e2', employeeId: 'AWF-2', name: 'Ben', status: 'ACTIVE', joiningDate: null, department: null },
];

test('HR balances use database approval states and existing entitlement rules by leave type', () => {
  const balances = buildHrLeaveBalances(employees, [
    { employeeId: 'e1', leaveType: 'PRIVILEGE', startDate: '2026-02-01', endDate: '2026-02-02', halfDayPortion: null, totalDays: 2, status: 'APPROVED' },
    { employeeId: 'e1', leaveType: 'PRIVILEGE', startDate: '2026-03-01', endDate: '2026-03-01', halfDayPortion: 'FIRST_HALF', totalDays: 0.5, status: 'APPROVED' },
    { employeeId: 'e1', leaveType: 'PRIVILEGE', startDate: '2026-04-01', endDate: '2026-04-01', halfDayPortion: 'SECOND_HALF', totalDays: 0.5, status: 'PENDING' },
    { employeeId: 'e1', leaveType: 'CASUAL', startDate: '2026-05-01', endDate: '2026-05-01', halfDayPortion: 'FIRST_HALF', totalDays: 0.5, status: 'APPROVED' },
    { employeeId: 'e1', leaveType: 'UNPAID', startDate: '2026-06-01', endDate: '2026-06-02', halfDayPortion: null, totalDays: 2, status: 'REJECTED' },
  ], 2026);

  assert.deepEqual(balances.filter((row) => row.employeeId === 'e1'), [
    { employeeId: 'e1', employeeCode: 'AWF-1', employeeName: 'Asha', department: 'People', leaveType: 'CASUAL', allocatedDays: null, approvedDays: 0.5, pendingDays: 0, remainingDays: null, allocationState: 'UNCONFIGURED' },
    { employeeId: 'e1', employeeCode: 'AWF-1', employeeName: 'Asha', department: 'People', leaveType: 'SICK', allocatedDays: null, approvedDays: 0, pendingDays: 0, remainingDays: null, allocationState: 'UNCONFIGURED' },
    { employeeId: 'e1', employeeCode: 'AWF-1', employeeName: 'Asha', department: 'People', leaveType: 'PRIVILEGE', allocatedDays: 16, approvedDays: 2.5, pendingDays: 0.5, remainingDays: 13.5, allocationState: 'CONFIGURED' },
    { employeeId: 'e1', employeeCode: 'AWF-1', employeeName: 'Asha', department: 'People', leaveType: 'UNPAID', allocatedDays: null, approvedDays: 0, pendingDays: 0, remainingDays: null, allocationState: 'UNCONFIGURED' },
  ]);
  assert.equal(balances.find((row) => row.employeeId === 'e2' && row.leaveType === 'PRIVILEGE')?.allocationState, 'JOINING_DATE_REQUIRED');
});

test('HR balance calculations split date ranges by selected year and do not count rejected requests', () => {
  const [balance] = buildHrLeaveBalances([employees[0]], [
    { employeeId: 'e1', leaveType: 'PRIVILEGE', startDate: '2025-12-31', endDate: '2026-01-01', halfDayPortion: null, totalDays: 2, status: 'APPROVED' },
    { employeeId: 'e1', leaveType: 'PRIVILEGE', startDate: '2026-02-01', endDate: '2026-03-01', halfDayPortion: null, totalDays: 29, status: 'REJECTED' },
  ], 2026).filter((row) => row.leaveType === 'PRIVILEGE');
  assert.equal(balance.approvedDays, 1);
  assert.equal(balance.remainingDays, 15);
});
