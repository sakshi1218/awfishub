// Run: node --import tsx --test src/lib/dashboard-mapping.test.ts
// M14: dashboards are chosen from the REAL identity through verified mappings only. Unknown, unmapped, ineligible,
// signed-out, unlinked, loading and failed states never fall back to a privileged dashboard. Offline: pure + source guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveVerifiedDashboard } from './dashboard-mapping';
import type { SessionIdentity } from './session-identity-client';

const identity = (over: Partial<SessionIdentity> = {}): SessionIdentity => ({
  employee: { id: '66666666-6666-4666-8666-666666666666', employeeId: 'ML-X01', name: 'Test', designation: 'x', status: 'ACTIVE', departmentId: null },
  eligible: true,
  isFounder: false,
  roles: [],
  bundles: [],
  capabilities: {},
  departmentGrants: {},
  ...over,
});

test('mapping: only an eligible RBAC Founder maps to the Founder dashboard', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ isFounder: true, roles: ['FOUNDER'] })), { kind: 'mapped', dashboard: 'FOUNDER' });
  // A FOUNDER role string without the server's isFounder flag is not enough.
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ roles: ['FOUNDER'] })).kind, 'unsupported');
});

test('mapping: an eligible effective ADMIN role maps to the Administrator dashboard', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['ADMIN'] })), { kind: 'mapped', dashboard: 'ADMIN' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE', 'ADMIN'] })), { kind: 'mapped', dashboard: 'ADMIN' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ eligible: false, roles: ['ADMIN'] })).kind, 'ineligible');
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ employee: { ...identity().employee, status: 'INACTIVE' }, roles: ['ADMIN'] })).kind, 'ineligible');
});

test('mapping: HR requires an effective HR role and employees.view capability', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['HR'], capabilities: { 'employees.view': ['ORG'] } })), { kind: 'mapped', dashboard: 'HR' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ roles: ['HR'] })).kind, 'unsupported');
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ capabilities: { 'employees.view': ['ORG'] } })).kind, 'unsupported');
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['HR', 'ADMIN'], capabilities: { 'employees.view': ['ORG'] } })), { kind: 'mapped', dashboard: 'ADMIN' });
});

test('mapping: Founder has deterministic priority over ADMIN and other supported roles', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ isFounder: true, roles: ['ADMIN', 'FOUNDER'] })), { kind: 'mapped', dashboard: 'FOUNDER' });
});

test('mapping: Employee is the lowest-priority workspace; Trainer workspace requires the dedicated role', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE'] })), { kind: 'mapped', dashboard: 'EMPLOYEE' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE', 'TRAINER'] })), { kind: 'mapped', dashboard: 'TRAINER' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE'], employee: { ...identity().employee, designation: 'Trainer' } })), { kind: 'mapped', dashboard: 'EMPLOYEE' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE', 'ADMIN'] })), { kind: 'mapped', dashboard: 'ADMIN' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE', 'HR'], capabilities: { 'employees.view': ['ORG'] } })), { kind: 'mapped', dashboard: 'HR' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE'], isFounder: true })), { kind: 'mapped', dashboard: 'FOUNDER' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ roles: ['EMPLOYEE'], eligible: false })).kind, 'ineligible');
});

test('mapping: Counselor gets its independent workspace without changing Founder or Employee priority', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['COUNSELOR'] })), { kind: 'mapped', dashboard: 'COUNSELOR' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['COUNSELOR', 'EMPLOYEE'] })), { kind: 'mapped', dashboard: 'COUNSELOR' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['COUNSELOR', 'ADMIN'] })), { kind: 'mapped', dashboard: 'ADMIN' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['COUNSELOR'], isFounder: true })), { kind: 'mapped', dashboard: 'FOUNDER' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ roles: ['COUNSELOR'], eligible: false })).kind, 'ineligible');
});

test('mapping: Sales roles get the independent Sales workspace and Founder keeps oversight priority', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['SALES_EMPLOYEE'] })), { kind: 'mapped', dashboard: 'SALES' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['SALES_DIRECTOR'] })), { kind: 'mapped', dashboard: 'SALES' });
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: ['SALES_DIRECTOR'], isFounder: true })), { kind: 'mapped', dashboard: 'FOUNDER' });
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ roles: ['SALES_EMPLOYEE'], eligible: false })).kind, 'ineligible');
});

test('mapping: unsupported backend roles stay explicitly unsupported (no privileged fallback)', () => {
  for (const role of ['DIRECTOR', 'OPERATIONS_HEAD', 'MANAGER', 'FINANCE', 'MEDIA', 'CHAIRPERSON', 'UNKNOWN_ROLE']) {
    assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: [role] })), { kind: 'unsupported', roles: [role] }, role);
  }
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ roles: [], bundles: ['ELEVATED_DIRECTOR'] })), { kind: 'unsupported', roles: [] });
});

test('mapping: ineligible, signed-out, unlinked, loading and unavailable never resolve to a dashboard', () => {
  assert.equal(resolveVerifiedDashboard('signed-in', identity({ eligible: false, isFounder: true })).kind, 'ineligible');
  assert.equal(resolveVerifiedDashboard('signed-out', null).kind, 'signed-out');
  assert.equal(resolveVerifiedDashboard('not-linked', null).kind, 'not-linked');
  assert.equal(resolveVerifiedDashboard('loading', null).kind, 'loading');
  assert.equal(resolveVerifiedDashboard('unavailable', null).kind, 'unavailable');
  assert.equal(resolveVerifiedDashboard('signed-in', null).kind, 'unavailable');
});

const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const code = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('guard: the mapping never reads demo state; demo mode requires a signed-in session', () => {
  assert.doesNotMatch(code('src/lib/dashboard-mapping.ts'), /AppContext|useApp|currentRole|currentEmployee|localStorage|CHAIRPERSON/);
  const hook = code('src/context/useDashboardPresentation.ts');
  // Signed-in alone is NOT enough: /api/me reports 'signed-in' for ineligible accounts too.
  assert.match(hook, /app\.demoPreview && auth\.status === 'signed-in' && auth\.identity\?\.eligible === true/);
  assert.doesNotMatch(hook, /localStorage|sessionStorage|fetch\(/);
});

test('guard: the dashboard page has no default privileged dashboard', () => {
  const page = code('src/app/page.tsx');
  assert.doesNotMatch(page, /default:\s*return\s*<\w*Dashboard/);
  assert.match(page, /mode === 'real'/);
});

test('guard: the home dispatcher uses the verified ADMIN mapping', () => {
  assert.match(code('src/app/page.tsx'), /dashboard === 'ADMIN'/);
});

test('guard: Employee login and direct workspace routing use verified identity and retain higher-role priority', () => {
  assert.match(code('src/app/login/page.tsx'), /fetchSessionIdentity/);
  assert.match(code('src/app/login/page.tsx'), /dashboard === 'EMPLOYEE'/);
  const workspaceLayout = code('src/components/employee/EmployeeWorkspaceLayout.tsx');
  assert.match(workspaceLayout, /resolveVerifiedDashboard/);
  assert.match(workspaceLayout, /dashboard === 'EMPLOYEE'/);
  assert.match(workspaceLayout, /employee\.status === 'ACTIVE'/);
  const routeLayout = code('src/app/employee/workspace/layout.tsx');
  assert.match(routeLayout, /EmployeeWorkspaceLayout/);
  assert.match(code('src/app/page.tsx'), /dashboard === 'EMPLOYEE'[\s\S]*?EmployeeWorkspaceRedirect/);
  assert.match(code('src/app/employee/workspace/page.tsx'), /EmployeeDashboardOverview/);
  assert.match(code('src/app/employee/workspace/profile/page.tsx'), /MyProfilePage/);
  const employeeDashboard = code('src/components/dashboard/EmployeeDashboardOverview.tsx');
  assert.match(employeeDashboard, /employee\/workspace\/profile/);
  assert.match(employeeDashboard, /employeeWorkspaceHref\(notification\.linkUrl\)/);
  assert.doesNotMatch(employeeDashboard, /href="\/(?:attendance|leave|my-profile|my-reports|my-tasks|meetings|notifications)"/);
});

test('guard: Employee navigation stays inside the dedicated workspace and omits document access', () => {
  const sidebar = code('src/components/layout/Sidebar.tsx');
  assert.match(sidebar, /employeeWorkspace/);
  const employeeNav = sidebar.slice(sidebar.indexOf('const verifiedEmployeeNavItems'), sidebar.indexOf('const hrNavItems'));
  for (const section of ['workspace', 'profile', 'attendance', 'leave', 'reports', 'tasks', 'meetings', 'notifications']) {
    assert.match(employeeNav, new RegExp(`/employee/workspace${section === 'workspace' ? "'" : `/${section}'`}`));
  }
  assert.doesNotMatch(employeeNav, /documents|\/hr|\/admin/);
});

test('guard: HR routing and direct workspace access require the verified HR role and employees.view', () => {
  assert.match(code('src/app/page.tsx'), /dashboard === 'HR'[\s\S]*?return <HRWorkspaceEntry \/>/);
  const dashboard = code('src/components/hr/HRDashboard.tsx');
  assert.match(dashboard, /identity\.roles\.includes\('HR'\)/);
  assert.match(dashboard, /identityHolds\(identity, 'employees\.view'\)/);
  const sidebar = code('src/components/layout/Sidebar.tsx');
  assert.match(sidebar, /hrWorkspace[\s\S]*?hrNavItems/);
  assert.match(sidebar, /href: '\/employees'[\s\S]*?href: '\/attendance'[\s\S]*?href: '\/leave'/);
});

test('guard: /admin uses an identity-aware gate and keeps synthetic preview separate', () => {
  const route = code('src/app/admin/page.tsx');
  assert.match(route, /AdminWorkspaceRoute/);
  const gate = code('src/components/admin/AdminWorkspaceRoute.tsx');
  assert.match(gate, /resolveAdminWorkspaceAccess/);
  assert.match(gate, /demo-preview/);
  assert.match(gate, /operational/);
});

test('guard: the demo-only persona route list no longer blocks the Admin route gate', () => {
  assert.doesNotMatch(code('src/lib/demo-persona-routes.ts'), /'\/admin'/);
});

test('guard: real Admin presentation is separate from the legacy Admin console', () => {
  const presentation = code('src/context/useDashboardPresentation.ts');
  assert.match(presentation, /adminWorkspace/);
  const sidebar = code('src/components/layout/Sidebar.tsx');
  const start = sidebar.indexOf('const realAdminNavSections');
  const end = sidebar.indexOf('const employeeNavItems', start);
  const realAdminNav = sidebar.slice(start, end);
  assert.match(realAdminNav, /href: '\/admin'/);
  assert.doesNotMatch(realAdminNav, /Employee Access|System Settings|\/accounts|\/settings|\/hr/);
});

test('guard: Founder still owns the existing real dashboard branch', () => {
  const page = code('src/app/page.tsx');
  assert.match(page, /resolution\.kind === 'mapped' && resolution\.dashboard === 'FOUNDER'[\s\S]*?return <FounderDashboard \/>/);
});

test('guard: operational Admin overview has no mock employee, permission or history source', () => {
  const overview = code('src/components/admin/AdminWorkspaceOverview.tsx');
  assert.doesNotMatch(overview, /MOCK_|usePermissionStore|localStorage|AdminDashboard/);
});
