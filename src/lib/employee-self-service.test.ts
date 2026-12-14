import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

test('employee attendance uses only own-scoped capabilities and queries the verified employee id', () => {
  const page = source('src/app/employee/workspace/attendance/page.tsx');
  assert.match(page, /attendance\.view'\]\?\.includes\('OWN'\)/);
  assert.match(page, /attendance\.checkin'\]\?\.includes\('OWN'\)/);
  assert.match(page, /attendance\.correction\.request'\]\?\.includes\('OWN'\)/);
  assert.match(page, /\/api\/attendance\?employeeId=\$\{encodeURIComponent\(identity\.employee\.id\)\}/);
  assert.match(page, /\/api\/attendance\/corrections\?employeeId=\$\{encodeURIComponent\(identity\.employee\.id\)\}/);
  assert.doesNotMatch(page, /body:\s*JSON\.stringify\(\{[^}]*employeeId/);
  assert.doesNotMatch(page, /attendance\.correction\.(?:review|admin)/);
});

test('employee leave uses own-scoped capabilities, own request filtering and no approval actions', () => {
  const page = source('src/app/employee/workspace/leave/page.tsx');
  assert.match(page, /leave\.view'\]\?\.includes\('OWN'\)/);
  assert.match(page, /leave\.request'\]\?\.includes\('OWN'\)/);
  assert.match(page, /leave\.cancel_own'\]\?\.includes\('OWN'\)/);
  assert.match(page, /\/api\/leave\?employeeId=\$\{encodeURIComponent\(identity\.employee\.id\)\}/);
  assert.doesNotMatch(page, /body:\s*JSON\.stringify\(\{[^}]*employeeId/);
  assert.doesNotMatch(page, /action:\s*'(?:APPROVE|REJECT|ESCALATE)'/);
  assert.match(page, /holidays\.view'\]\?\.includes\('ORG'\)/);
});

test('successful attendance and leave changes signal the existing employee dashboard to refresh', () => {
  const dashboard = source('src/components/dashboard/EmployeeDashboardOverview.tsx');
  assert.match(dashboard, /addEventListener\(EMPLOYEE_DASHBOARD_REFRESH_EVENT/);
  const attendance = source('src/app/employee/workspace/attendance/page.tsx');
  const leave = source('src/app/employee/workspace/leave/page.tsx');
  assert.match(attendance, /dispatchEvent\(new Event\(EMPLOYEE_DASHBOARD_REFRESH_EVENT\)\)/);
  assert.match(leave, /dispatchEvent\(new Event\(EMPLOYEE_DASHBOARD_REFRESH_EVENT\)\)/);
});
