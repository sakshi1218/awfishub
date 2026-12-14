import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveHrOverviewRoute } from './hr-overview-routing';
import { employeeManagementBase, isHrWorkspacePath } from './employee-management-paths';
import type { SessionIdentity } from './session-identity-client';

const baseIdentity = (overrides: Partial<SessionIdentity> = {}): SessionIdentity => ({
  employee: { id: '11111111-1111-4111-8111-111111111111', employeeId: 'AWF-000001', name: 'Test', designation: 'Test', status: 'ACTIVE', departmentId: null },
  eligible: true,
  isFounder: false,
  roles: [],
  bundles: [],
  capabilities: {},
  departmentGrants: {},
  ...overrides,
});

test('/hr selects the Founder overview from verified Founder identity without requiring HR role', () => {
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ isFounder: true, roles: ['FOUNDER'] })), 'founder');
});

test('/hr sends authorized HR users to the independent workspace only with employees.view', () => {
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ roles: ['HR'], capabilities: { 'employees.view': ['ORG'] } })), 'hr');
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ roles: ['HR'] })), 'denied');
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ capabilities: { 'employees.view': ['ORG'] } })), 'denied');
});

test('/hr denies ordinary, ineligible, inactive and unavailable identities', () => {
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity()), 'denied');
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ isFounder: true, eligible: false })), 'denied');
  assert.equal(resolveHrOverviewRoute('signed-in', baseIdentity({ isFounder: true, employee: { ...baseIdentity().employee, status: 'INACTIVE' } })), 'denied');
  assert.equal(resolveHrOverviewRoute('signed-out', null), 'denied');
  assert.equal(resolveHrOverviewRoute('unavailable', null), 'denied');
});

test('/hr Founder layout restores the general sidebar while the HR operational sidebar remains separate', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const layout = fs.readFileSync(path.join(root, 'src/components/layout/AppLayout.tsx'), 'utf8');
  const sidebar = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
  assert.match(layout, /isBusinessPillarsModule && !hrWorkspace && !isChairperson/);
  assert.match(sidebar, /label: 'HR', href: '\/hr', icon: Users, visible: isChairperson/);
  assert.match(sidebar, /\['Employees', 'HR', 'Organization Chart', 'Department Dashboard'\]/);
  const founderRoute = fs.readFileSync(path.join(root, 'src/app/hr/page.tsx'), 'utf8');
  assert.match(founderRoute, /route === 'founder'[\s\S]*FounderHROverview/);
  assert.match(founderRoute, /route === 'hr'[\s\S]*HRWorkspaceEntry/);
});

test('HR workspace routes are separated from the Founder overview and reuse existing business pages', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  for (const route of [
    'src/app/hr/workspace/layout.tsx',
    'src/app/hr/workspace/page.tsx',
    'src/app/hr/workspace/employees/page.tsx',
    'src/app/hr/workspace/employees/new/page.tsx',
    'src/app/hr/workspace/employees/[id]/page.tsx',
    'src/app/hr/workspace/onboarding/page.tsx',
    'src/app/hr/workspace/documents/page.tsx',
    'src/app/hr/workspace/reports/page.tsx',
  ]) assert.equal(fs.existsSync(path.join(root, route)), true, `${route} exists`);
  const appPage = fs.readFileSync(path.join(root, 'src/app/page.tsx'), 'utf8');
  assert.match(appPage, /dashboard === 'HR'[\s\S]*?HRWorkspaceEntry/);
  const sidebar = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
  const start = sidebar.indexOf('const hrNavItems');
  const end = sidebar.indexOf('const trainerNavItems', start);
  const hrNav = sidebar.slice(start, end);
  assert.match(hrNav, /HR Dashboard'[\s\S]*?\/hr\/workspace/);
  assert.match(hrNav, /Employees'[\s\S]*?\/hr\/workspace\/employees/);
  assert.match(hrNav, /Onboarding'[\s\S]*?\/hr\/workspace\/onboarding/);
  assert.match(hrNav, /Attendance'[\s\S]*?\/hr\/workspace\/attendance/);
  assert.match(hrNav, /Leave Management'[\s\S]*?\/hr\/workspace\/leave/);
  assert.match(hrNav, /Reports'[\s\S]*?\/hr\/workspace\/reports/);
  assert.match(hrNav, /Documents'\s*, href: '\/hr\/workspace\/documents/);
  assert.doesNotMatch(hrNav, /Employee Lifecycle|Notifications/);
  const workspaceLayout = fs.readFileSync(path.join(root, 'src/components/hr/HRWorkspaceLayout.tsx'), 'utf8');
  assert.match(workspaceLayout, /pathname === '\/hr\/workspace\/documents'[\s\S]*identity\.isFounder[\s\S]*identityHolds\(identity, 'documents\.view'\)/);
  assert.match(workspaceLayout, /identity\?\.eligible === true/);
  assert.match(workspaceLayout, /identity\.employee\.status === 'ACTIVE'/);
  assert.match(workspaceLayout, /identity\.roles\.includes\('HR'\)/);
  assert.match(workspaceLayout, /identityHolds\(identity, 'employees\.view'\)/);
  const onboardingPage = fs.readFileSync(path.join(root, 'src/app/hr/workspace/onboarding/page.tsx'), 'utf8');
  assert.match(onboardingPage, /@\/app\/hr\/onboarding\/page/);
  const employeesPage = fs.readFileSync(path.join(root, 'src/app/hr/workspace/employees/page.tsx'), 'utf8');
  assert.match(employeesPage, /@\/app\/employees\/page/);
  const workspaceEntry = fs.readFileSync(path.join(root, 'src/components/hr/HRWorkspaceEntry.tsx'), 'utf8');
  assert.match(workspaceEntry, /router\.replace\('\/hr\/workspace'\)/);
});

test('HR dashboard integrates authorized operations and keeps document metrics unavailable without coupling loaders', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const dashboard = fs.readFileSync(path.join(root, 'src/components/hr/HRDashboard.tsx'), 'utf8');
  assert.match(dashboard, /HR action center/);
  assert.match(dashboard, /api\/hr\/onboarding/);
  assert.match(dashboard, /api\/attendance\?from=/);
  assert.match(dashboard, /accessReadiness !== 'READY'/);
  assert.match(dashboard, /Document statistics are unavailable until the document backend is deployed/);
  assert.doesNotMatch(dashboard, /api\/documents/);
  assert.ok(dashboard.includes('/hr/workspace/reports'));
  assert.ok(dashboard.includes('/hr/workspace/leave?tab=requests'));
  assert.ok(dashboard.includes('/hr/workspace/attendance?tab=corrections'));
});

test('HR employee document route does not use mock records and reports the missing secure backend', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const page = fs.readFileSync(path.join(root, 'src/app/hr/workspace/documents/page.tsx'), 'utf8');
  assert.match(page, /documents\.view:ORG/);
  assert.match(page, /no database-backed employee document model, directory API, or private storage preview\/download service/i);
  assert.doesNotMatch(page, /MOCK_DOCUMENTS|useApp\(|createSignedUrl|storage\.from/);
});

test('HR leave workspace uses the authorized leave APIs and HR approval capability', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const page = fs.readFileSync(path.join(root, 'src/app/hr/workspace/leave/page.tsx'), 'utf8');
  assert.match(page, /capabilities\['leave\.view'\].*includes\('ORG'\)/);
  assert.match(page, /capabilities\['leave\.approve\.hr'\].*includes\('ORG'\)/);
  assert.match(page, /\/api\/leave\?page=1&pageSize=100/);
  assert.match(page, /\/api\/leave\/\$\{encodeURIComponent\(item\.id\)\}/);
  assert.match(page, /decisionReason\.trim\(\)\.length < 3/);
});

test('HR leave management exposes balances and keeps unconfigured holiday data unavailable', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const page = fs.readFileSync(path.join(root, 'src/app/hr/workspace/leave/page.tsx'), 'utf8');
  assert.match(page, /Leave Balances/);
  assert.match(page, /Holiday Calendar/);
  assert.match(page, /buildHrLeaveBalances/);
  assert.match(page, /No holiday calendar data model or authorized holiday API is configured/i);
});

test('employee actions keep HR workspace links under its route namespace', () => {
  assert.equal(isHrWorkspacePath('/hr/workspace'), true);
  assert.equal(isHrWorkspacePath('/hr/workspace/onboarding'), true);
  assert.equal(isHrWorkspacePath('/hr'), false);
  assert.equal(employeeManagementBase('/hr/workspace/employees/new'), '/hr/workspace/employees');
  assert.equal(employeeManagementBase('/hr/workspace/employees/abc'), '/hr/workspace/employees');
  assert.equal(employeeManagementBase('/employees'), '/employees');
});
