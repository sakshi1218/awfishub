// Run: node --import tsx --test src/lib/trainer-workspace.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { isTrainerRoute, isTrainerWorkspaceNavActive, TRAINER_WORKSPACE_NAVIGATION } from './trainer-workspace';
import { resolveVerifiedDashboard } from './dashboard-mapping';
import type { SessionIdentity } from './session-identity-client';

const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

function identity(roles: string[] = ['TRAINER'], designation = 'Trainer'): SessionIdentity {
  return {
    employee: { id: 'trainer-1', employeeId: 'EMP-1', name: 'Trainer', designation, status: 'ACTIVE', departmentId: 'dept-1' },
    eligible: true, isFounder: roles.includes('FOUNDER'), roles, bundles: [], capabilities: roles.includes('HR') ? { 'employees.view': ['ORG'] } : {}, departmentGrants: {},
  };
}

test('verified dashboard routing preserves higher-priority roles and requires the dedicated Trainer role', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity()), { kind: 'mapped', dashboard: 'TRAINER' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity(['ADMIN', 'EMPLOYEE'])), { kind: 'mapped', dashboard: 'ADMIN' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity(['EMPLOYEE'], 'Trainer')), { kind: 'mapped', dashboard: 'EMPLOYEE' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity(['FOUNDER', 'TRAINER'])), { kind: 'mapped', dashboard: 'FOUNDER' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity(['HR', 'TRAINER'], 'Coach')), { kind: 'mapped', dashboard: 'HR' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity([])).kind, 'unsupported');
});

test('only operational Trainer workspace routes select the isolated shell', () => {
  for (const route of ['/trainer/workspace', '/trainer/workspace/batches', '/trainer/workspace/schedule']) {
    assert.equal(isTrainerRoute(route), true, route);
  }
  for (const route of ['/trainer/dashboard', '/trainer/schedule', '/trainerish/workspace', '/employee/workspace', '/education']) {
    assert.equal(isTrainerRoute(route), false, route);
  }
  const routeShell = source('src/components/auth-shell/RouteShell.tsx');
  assert.match(routeShell, /isTrainerRoute\(pathname\)[\s\S]*?children[\s\S]*?<AppProvider>/);
  const catchall = source('src/app/[...slug]/page.tsx');
  assert.match(catchall, /pathname === '\/trainer\/dashboard'[\s\S]*?FounderTrainerDepartmentOverview[\s\S]*?if \(pathname\.startsWith\('\/trainer\/'\)\) redirect\('\/trainer\/workspace'\)/);
});

test('Trainer shell requires the verified TRAINER dashboard mapping and active identity', () => {
  const layout = source('src/components/trainer/TrainerWorkspaceLayout.tsx');
  assert.match(layout, /resolveVerifiedDashboard\(status, identity\)/);
  assert.match(layout, /resolution\.dashboard === 'TRAINER'/);
  assert.match(layout, /identity\.employee\.status === 'ACTIVE'/);
  assert.match(layout, /identity\.roles\.includes\('TRAINER'\)/);
  assert.match(layout, /Trainer navigation/);
  assert.match(layout, /Logout/);
  assert.doesNotMatch(layout, /AppProvider|AppLayout|<Sidebar|currentEmployee/);
});

test('Trainer navigation keeps training and personal operations inside the Trainer workspace', () => {
  assert.deepEqual(TRAINER_WORKSPACE_NAVIGATION.map((item) => item.label), [
    'Dashboard', 'My Profile', 'My Batches', 'Students', 'Training Schedule', 'Student Attendance',
    'Course Progress', 'Assessments', 'Training Reports', 'My Attendance', 'Leave Management',
    'Daily Work Reports', 'My Tasks', 'Meetings', 'Notifications',
  ]);
  assert.equal(isTrainerWorkspaceNavActive('/trainer/workspace', '/trainer/workspace'), true);
  assert.equal(isTrainerWorkspaceNavActive('/trainer/workspace/profile/edit', '/trainer/workspace/profile'), true);
  assert.equal(isTrainerWorkspaceNavActive('/trainer/workspace/profile', '/trainer/workspace'), false);
  const pages = source('src/components/trainer/TrainerUnavailablePage.tsx');
  assert.match(pages, /Unavailable/);
  assert.match(pages, /no live Trainer data API/i);
  assert.doesNotMatch(pages, /lms-demo-data|demoBatches|demoStudents/);
});

test('Trainer workspace bypasses the mock dashboard and never adds Employee permissions', () => {
  const catchall = source('src/app/[...slug]/page.tsx');
  assert.match(catchall, /if \(pathname\.startsWith\('\/trainer\/'\)\) redirect\('\/trainer\/workspace'\)/);
  const dashboard = source('src/components/trainer/TrainerWorkspaceEntry.tsx');
  assert.match(dashboard, /identityHolds/);
  assert.match(dashboard, /Unavailable/);
  for (const permission of ['attendance.view', 'leave.view', 'tasks.view', 'dailyreports.view', 'meetings.view', 'notifications.view_own']) {
    assert.ok(dashboard.includes(permission), `Trainer dashboard must gate ${permission} data by the verified capability`);
  }
  for (const [route, permission] of [
    ['attendance', 'attendance.view'], ['leave', 'leave.view'], ['tasks', 'tasks.view'],
    ['reports', 'dailyreports.view'], ['meetings', 'meetings.view'], ['notifications', 'notifications.view_own'],
  ]) {
    assert.ok(source(`src/app/employee/workspace/${route}/page.tsx`).includes(`capabilities['${permission}']`), `${route} must keep its existing capability guard`);
  }
  assert.doesNotMatch(dashboard, /roles\.push\('EMPLOYEE'\)|grant.*EMPLOYEE/i);
  const wrappers = source('src/app/trainer/workspace/attendance/page.tsx');
  assert.match(wrappers, /EmployeeAttendancePage/);
  assert.doesNotMatch(wrappers, /EMPLOYEE.*capabilit|roles\.includes\('EMPLOYEE'\)/);
  assert.match(source('src/app/trainer/workspace/layout.tsx'), /TrainerWorkspaceLayout/);
  assert.match(source('src/app/employee/workspace/attendance/page.tsx'), /attendance\.view'\]\?\.includes\('OWN'\)/);
  assert.match(source('src/app/employee/workspace/leave/page.tsx'), /leave\.request'\]\?\.includes\('OWN'\)/);
  assert.match(source('src/components/employee/WorkspaceRouteContext.tsx'), /createContext\('\/employee\/workspace'\)/);
  assert.match(source('src/components/trainer/TrainerWorkspaceLayout.tsx'), /WorkspaceRouteProvider root="\/trainer\/workspace"/);
});
