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

test('mapping: every other backend role is explicitly unsupported (no privileged fallback)', () => {
  for (const role of ['DIRECTOR', 'OPERATIONS_HEAD', 'ADMIN', 'HR', 'MANAGER', 'EMPLOYEE', 'SALES_DIRECTOR', 'SALES_EMPLOYEE', 'FINANCE', 'MEDIA', 'CHAIRPERSON', 'UNKNOWN_ROLE']) {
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
