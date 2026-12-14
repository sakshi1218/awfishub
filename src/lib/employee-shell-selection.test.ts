// Run: node --import tsx --test src/lib/employee-shell-selection.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { EMPLOYEE_WORKSPACE_NAVIGATION, isEmployeeWorkspaceNavActive, isEmployeeWorkspacePath } from './employee-shell-selection';

const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

test('Employee workspace routes select their isolated shell on direct navigation and refresh', () => {
  for (const route of [
    '/employee/workspace',
    '/employee/workspace/profile',
    '/employee/workspace/attendance',
    '/employee/workspace/leave',
    '/employee/workspace/reports',
    '/employee/workspace/tasks',
    '/employee/workspace/meetings',
    '/employee/workspace/notifications',
  ]) assert.equal(isEmployeeWorkspacePath(route), true, route);
  assert.equal(isEmployeeWorkspacePath('/employee/workspaceevil'), false);
  assert.equal(isEmployeeWorkspacePath('/hr/workspace'), false);
  assert.equal(isEmployeeWorkspacePath('/admin'), false);
  assert.equal(isEmployeeWorkspacePath('/employee/workspace/attendance'), true, 'pathname remains in Employee shell regardless of query filters');

  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  assert.match(routeShell, /AuthProvider[\s\S]*?isEmployeeWorkspacePath\(pathname\)[\s\S]*?children[\s\S]*?AppProvider[\s\S]*?<AppLayout>/);
  assert.match(routeShell, /isEmployeeWorkspacePath\(pathname\)\s*\|\|\s*isTrainerRoute\(pathname\)[\s\S]*?\?\s*children\s*:\s*<AppProvider>/);
  assert.equal(EMPLOYEE_WORKSPACE_NAVIGATION.length, 8);
  const profileHref = EMPLOYEE_WORKSPACE_NAVIGATION.find((item) => item.label === 'My Profile')!.href;
  assert.equal(isEmployeeWorkspaceNavActive('/employee/workspace/profile', profileHref), true);
  assert.equal(isEmployeeWorkspaceNavActive('/employee/workspace/profile/edit', profileHref), true);
  assert.equal(isEmployeeWorkspaceNavActive('/employee/workspace/attendance', profileHref), false);
  assert.equal(isEmployeeWorkspaceNavActive('/employee/workspace/profile', '/employee/workspace'), false);
});

test('dedicated sidebar exposes only the Employee workflows and Logout with active states', () => {
  const layout = source('src/components/employee/EmployeeWorkspaceLayout.tsx');
  assert.deepEqual(EMPLOYEE_WORKSPACE_NAVIGATION.map((item) => item.label), [
    'Dashboard', 'My Profile', 'Attendance', 'Leave Management', 'Daily Work Reports', 'My Tasks', 'Meetings', 'Notifications',
  ]);
  assert.match(layout, /Logout/);
  assert.match(layout, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(layout, /EMPLOYEE_WORKSPACE_NAVIGATION/);
  assert.match(layout, /Verifying employee workspace access/);
  assert.match(layout, /resolveVerifiedDashboard/);
  assert.match(layout, /identity\?\.eligible === true/);
  assert.match(layout, /identity\.roles\.includes\('EMPLOYEE'\)/);
  assert.doesNotMatch(layout, /MindLyft|Mock UI State|NO_DEMO_PERSONA|currentEmployee/);
});

test('Employee route shell is isolated from generic Sidebar; authorization stays identity based', () => {
  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  const appLayout = source('src/components/layout/AppLayout.tsx');
  const employeeLayout = source('src/components/employee/EmployeeWorkspaceLayout.tsx');
  assert.match(routeShell, /isEmployeeWorkspacePath\(pathname\)[\s\S]*?children[\s\S]*?<AppLayout>/);
  assert.match(appLayout, /<Sidebar/);
  assert.doesNotMatch(employeeLayout, /<Sidebar/);
  assert.match(employeeLayout, /identity\.roles\.includes\('EMPLOYEE'\)/);
  for (const apiRoute of ['attendance', 'leave', 'daily-reports', 'tasks', 'meetings', 'notifications']) {
    assert.match(source(`src/app/api/${apiRoute}/route.ts`), /authorize: requireActor/);
  }
});

test('Founder, Admin, HR and Trainer role routing retains higher priority', () => {
  const mapping = source('src/lib/dashboard-mapping.ts');
  assert.match(mapping, /if \(identity\.isFounder === true\)/);
  assert.match(mapping, /ROLE_WORKSPACE_PRIORITY: readonly[^;]*= \['ADMIN', 'HR', 'TRAINER'\]/);
  assert.doesNotMatch(mapping, /designation\.trim\(\)\.toLowerCase\(\) === 'trainer'/);
  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  assert.match(routeShell, /isEmployeeWorkspacePath\(pathname\)[\s\S]*?: <AppProvider><AppLayout>/);
});
