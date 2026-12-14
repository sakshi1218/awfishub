import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeRoleAssignments, founderAssignableRoles, canFounderRevokeRole } from './founder-role-management-utils';

const now = Date.parse('2026-12-11T00:00:00.000Z');

test('role options come from the catalogue and omit inactive, protected, system-only and already active roles', () => {
  const catalogue = [
    { code: 'HR', name: 'Human Resources', isActive: true, isProtected: false, systemAssignOnly: false },
    { code: 'FINANCE', name: 'Finance', isActive: true, isProtected: false, systemAssignOnly: false },
    { code: 'OLD', name: 'Old', isActive: false, isProtected: false, systemAssignOnly: false },
    { code: 'FOUNDER', name: 'Founder', isActive: true, isProtected: true, systemAssignOnly: false },
    { code: 'ADMIN', name: 'Admin', isActive: true, isProtected: false, systemAssignOnly: true },
  ];
  assert.deepEqual(founderAssignableRoles(catalogue, new Set(['HR'])).map((role) => role.code), ['FINANCE']);
});

test('active role assignments honor validFrom, validTo and revocation', () => {
  const assignments = [
    { id: 'current', validFrom: '2026-12-10T00:00:00.000Z', validTo: null, revokedAt: null },
    { id: 'future', validFrom: '2026-12-12T00:00:00.000Z', validTo: null, revokedAt: null },
    { id: 'expired', validFrom: '2026-12-01T00:00:00.000Z', validTo: '2026-12-10T00:00:00.000Z', revokedAt: null },
    { id: 'revoked', validFrom: '2026-12-01T00:00:00.000Z', validTo: null, revokedAt: '2026-12-10T00:00:00.000Z' },
  ];
  assert.deepEqual(activeRoleAssignments(assignments, now).map((assignment) => assignment.id), ['current']);
});

test('Founder revocation controls exclude self, inactive, protected and system-only assignments', () => {
  const active = { id: 'assignment', validFrom: '2026-12-01T00:00:00.000Z', validTo: null, revokedAt: null, role: { isProtected: false, systemAssignOnly: false } };
  assert.equal(canFounderRevokeRole(active, 'founder', 'employee', now), true);
  assert.equal(canFounderRevokeRole(active, 'founder', 'founder', now), false);
  assert.equal(canFounderRevokeRole({ ...active, role: { ...active.role, isProtected: true } }, 'founder', 'employee', now), false);
  assert.equal(canFounderRevokeRole({ ...active, role: { ...active.role, systemAssignOnly: true } }, 'founder', 'employee', now), false);
});
