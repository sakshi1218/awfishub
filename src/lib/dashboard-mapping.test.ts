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

test('mapping: Founder has deterministic priority over ADMIN and other supported roles', () => {
  assert.deepEqual(resolveVerifiedDashboard('signed-in', identity({ isFounder: true, roles: ['ADMIN', 'FOUNDER'] })), { kind: 'mapped', dashboard: 'FOUNDER' });
});

test('mapping: unsupported backend roles stay explicitly unsupported (no privileged fallback)', () => {
  for (const role of ['DIRECTOR', 'OPERATIONS_HEAD', 'HR', 'MANAGER', 'EMPLOYEE', 'SALES_DIRECTOR', 'SALES_EMPLOYEE', 'FINANCE', 'MEDIA', 'CHAIRPERSON', 'UNKNOWN_ROLE']) {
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

const ROOT = path.resolve(__dirname, '..', '..');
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
