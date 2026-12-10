import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAdminWorkspaceAccess } from './admin-workspace-access';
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

test('Admin route admits only an eligible verified identity with the effective ADMIN role', () => {
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', identity({ roles: ['ADMIN'] }), 'real', false), { kind: 'operational' });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', identity({ roles: ['EMPLOYEE'] }), 'real', false), { kind: 'unsupported', roles: ['EMPLOYEE'] });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', identity({ roles: [] }), 'real', false), { kind: 'unsupported', roles: [] });
  assert.equal(resolveAdminWorkspaceAccess('signed-in', identity({ eligible: false, roles: ['ADMIN'] }), 'real', false).kind, 'ineligible');
  assert.equal(resolveAdminWorkspaceAccess('signed-in', identity({ employee: { ...identity().employee, status: 'INACTIVE' }, roles: ['ADMIN'] }), 'real', false).kind, 'ineligible');
});

test('Admin route retains authentication states and refuses unlinked sessions', () => {
  assert.deepEqual(resolveAdminWorkspaceAccess('loading', null, 'real', false), { kind: 'loading' });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-out', null, 'real', false), { kind: 'signed-out' });
  assert.deepEqual(resolveAdminWorkspaceAccess('not-linked', null, 'real', false), { kind: 'not-linked' });
  assert.deepEqual(resolveAdminWorkspaceAccess('unavailable', null, 'real', false), { kind: 'unavailable' });
});

test('synthetic Admin persona is a separate eligible demo preview and cannot unlock real mode', () => {
  const employee = identity({ roles: ['EMPLOYEE'] });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', employee, 'demo', true), { kind: 'demo-preview' });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', employee, 'real', true), { kind: 'unsupported', roles: ['EMPLOYEE'] });
  assert.equal(resolveAdminWorkspaceAccess('signed-in', identity({ eligible: false }), 'demo', true).kind, 'ineligible');
});

test('Founder priority stays in the home resolver while explicit Admin route needs effective ADMIN', () => {
  const founder = identity({ isFounder: true, roles: ['FOUNDER'] });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', founder, 'real', false), { kind: 'unsupported', roles: ['FOUNDER'] });
  const both = identity({ isFounder: true, roles: ['FOUNDER', 'ADMIN'] });
  assert.deepEqual(resolveAdminWorkspaceAccess('signed-in', both, 'real', false), { kind: 'operational' });
});
