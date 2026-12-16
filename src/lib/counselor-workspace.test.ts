// Run: node --import tsx --test src/lib/counselor-workspace.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { COUNSELOR_WORKSPACE_NAVIGATION, isCounselorRoute, isCounselorWorkspaceNavActive } from './counselor-workspace';

test('Counselor routes are isolated and do not capture similarly prefixed paths', () => {
  assert.equal(isCounselorRoute('/counselor/workspace'), true);
  assert.equal(isCounselorRoute('/counselor/workspace/inquiries'), true);
  assert.equal(isCounselorRoute('/counselor/workspaceevil'), false);
  assert.equal(isCounselorRoute('/counselor/crm'), false);
  assert.equal(isCounselorWorkspaceNavActive('/counselor/workspace', '/counselor/workspace'), true);
  assert.equal(isCounselorWorkspaceNavActive('/counselor/workspace/inquiries', '/counselor/workspace'), false);
  assert.equal(isCounselorWorkspaceNavActive('/counselor/workspace/inquiries', '/counselor/workspace/inquiries'), true);
});

test('Counselor sidebar identifies implemented screens and explicitly marks future modules', () => {
  const implemented = COUNSELOR_WORKSPACE_NAVIGATION.filter((item) => item.kind === 'route').map((item) => item.label);
  const future = COUNSELOR_WORKSPACE_NAVIGATION.filter((item) => item.kind === 'future').map((item) => item.label);
  assert.deepEqual(implemented, ['Dashboard', 'My Inquiries', 'Counseling Pipeline', 'Counseling Sessions', 'Follow-ups', 'Admissions', 'Reports & Analytics', 'My Tasks', 'Attendance', 'Leave', 'Work Reports', 'Notifications', 'My Profile']);
  assert.deepEqual(future, ['Course Catalogue']);
  assert.ok(COUNSELOR_WORKSPACE_NAVIGATION.filter((item) => item.kind === 'future').every((item) => item.batch === 'Batch 2' && !('href' in item)));
});

test('CNS-001 workspace requests use a server-side verified-identity gate and bypass the prototype shell', () => {
  let root = __dirname;
  while (!existsSync(path.join(root, 'prisma/schema.prisma')) && path.dirname(root) !== root) root = path.dirname(root);
  const layout = readFileSync(path.join(root, 'src/app/counselor/workspace/layout.tsx'), 'utf8');
  const shell = readFileSync(path.join(root, 'src/components/auth-shell/RouteShell.tsx'), 'utf8');
  assert.match(layout, /requireActor\(\)/);
  assert.match(layout, /auth\.ctx\.eligible/);
  assert.match(layout, /roles\.has\('COUNSELOR'\).*isFounder/);
  assert.match(shell, /isCounselorRoute\(pathname\)/);
});
