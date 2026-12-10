import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateAdminEmployeeMetrics, filterSortAdminEmployees, paginateAdminEmployees, type AdminEmployeeRecord } from './admin-employee-utils';

const employees: AdminEmployeeRecord[] = [
  { id: '1', employeeId: 'E-03', name: 'Zoe Lane', designation: 'Analyst', status: 'ACTIVE', department: { id: 'd1', name: 'Ops' } },
  { id: '2', employeeId: 'E-01', name: 'amy river', designation: 'Designer', status: 'INACTIVE', department: { id: 'd1', name: 'Ops' } },
  { id: '3', employeeId: 'E-02', name: 'Ben Cole', designation: 'Analyst', status: 'ON_LEAVE', department: { id: 'd2', name: 'People' } },
  { id: '4', employeeId: 'E-04', name: 'Ava Moss', designation: 'Lead Analyst', status: 'ACTIVE', department: null },
];

test('metrics count records, active/inactive statuses, other statuses and unique assigned departments', () => {
  assert.deepEqual(calculateAdminEmployeeMetrics(employees), {
    total: 4, active: 2, inactive: 1, departments: 2,
    distribution: [['ACTIVE', 2], ['INACTIVE', 1], ['ON_LEAVE', 1]],
  });
  assert.deepEqual(calculateAdminEmployeeMetrics([]), { total: 0, active: 0, inactive: 0, departments: 0, distribution: [] });
});

test('directory search is case-insensitive across name, code and designation', () => {
  // "Analyst" is present in all three designations, including employee 3.
  assert.deepEqual(filterSortAdminEmployees(employees, { query: 'aNaLySt' }).map((e) => e.id), ['4', '3', '1']);
  assert.equal(filterSortAdminEmployees(employees, { query: 'e-01' })[0].id, '2');
  assert.deepEqual(filterSortAdminEmployees(employees, { query: 'nobody' }), []);
});

test('directory filters department and employment status together', () => {
  assert.deepEqual(filterSortAdminEmployees(employees, { department: 'd1', status: 'ACTIVE' }).map((e) => e.id), ['1']);
});

test('directory sorts names and codes in both directions', () => {
  assert.deepEqual(filterSortAdminEmployees(employees, { sortBy: 'name' }).map((e) => e.name), ['amy river', 'Ava Moss', 'Ben Cole', 'Zoe Lane']);
  assert.deepEqual(filterSortAdminEmployees(employees, { sortBy: 'employeeId', direction: 'desc' }).map((e) => e.employeeId), ['E-04', 'E-03', 'E-02', 'E-01']);
});

test('pagination is applied after filtering and sorting and handles empty results', () => {
  const matched = filterSortAdminEmployees(employees, { status: 'ACTIVE', sortBy: 'employeeId' });
  // Default direction is ascending by employee code: E-03 then E-04. Page numbers are one-based.
  assert.deepEqual(paginateAdminEmployees(matched, 2, 1), { rows: [employees[3]], pageCount: 2 });
  assert.deepEqual(paginateAdminEmployees([], 1, 10), { rows: [], pageCount: 1 });
});
