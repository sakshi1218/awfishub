import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterDirectory, paginateDirectory, sortDirectory, type EmployeeDirectoryRow } from './employee-management';

const rows: EmployeeDirectoryRow[] = [
  { id: '3', employeeId: 'DEMO-003', name: 'Zoe Ali', designation: 'Engineer', status: 'ACTIVE', joiningDate: '2025-02-01', department: { id: 'b', name: 'Product' }, reportingManager: null },
  { id: '2', employeeId: 'DEMO-002', name: 'Ravi Sen', email: 'ravi@example.test', designation: 'Analyst', status: 'INACTIVE', joiningDate: '2024-08-10', department: { id: 'a', name: 'People' }, reportingManager: null },
  { id: '1', employeeId: 'DEMO-001', name: 'Asha Dev', designation: 'Engineer', status: 'ACTIVE', joiningDate: '2026-03-15', department: { id: 'a', name: 'People' }, reportingManager: null },
];

test('employee directory filters on authorized employee fields', () => {
  assert.deepEqual(filterDirectory(rows, { query: 'ravi@', departmentId: 'ALL', designation: 'ALL', status: 'ALL' }).map((row) => row.id), ['2']);
  assert.deepEqual(filterDirectory(rows, { query: '', departmentId: 'a', designation: 'Engineer', status: 'ACTIVE' }).map((row) => row.id), ['1']);
});

test('employee directory sorting is stable and supports date and text fields', () => {
  assert.deepEqual(sortDirectory(rows, 'name', 'asc').map((row) => row.name), ['Asha Dev', 'Ravi Sen', 'Zoe Ali']);
  assert.deepEqual(sortDirectory(rows, 'joiningDate', 'desc').map((row) => row.id), ['1', '3', '2']);
});

test('employee directory pagination clamps invalid pages and reports page count', () => {
  assert.deepEqual(paginateDirectory(rows, 2, 2), { items: [rows[2]], page: 2, pageCount: 2 });
  assert.deepEqual(paginateDirectory(rows, 99, 2), { items: [rows[2]], page: 2, pageCount: 2 });
});
