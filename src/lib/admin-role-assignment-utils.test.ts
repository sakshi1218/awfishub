import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isApprovedAdminRole, availableAssignmentRoles, canManageDepartmentAccess, canRevokeDepartmentGrant, filterGrantablePermissionCodes, isActiveDepartmentGrant, canShowRoleAssignment, isRevocableRole } from './admin-role-assignment-utils';

test('assignment control requires eligible ORG authority and prevents self assignment', () => {
  assert.equal(canShowRoleAssignment({ eligible: true, capabilities: { 'rbac.roles.assign': ['ORG'] } }, 'actor', 'target'), true);
  assert.equal(canShowRoleAssignment({ eligible: true, capabilities: { 'rbac.roles.assign': ['DEPARTMENT'] } }, 'actor', 'target'), false);
  assert.equal(canShowRoleAssignment({ eligible: true, capabilities: {} }, 'actor', 'target'), false);
  assert.equal(canShowRoleAssignment({ eligible: true, capabilities: { 'rbac.roles.assign': ['ORG'] } }, 'same', 'same'), false);
  assert.equal(canShowRoleAssignment(null, null, 'target'), false);
});

test('role options exclude restricted, inactive and already active assignments', () => {
  const roles = [
    { code: 'TEAM', isActive: true, isProtected: false, systemAssignOnly: false },
    { code: 'ADMIN', isActive: true, isProtected: false, systemAssignOnly: true },
    { code: 'FOUNDER', isActive: true, isProtected: true, systemAssignOnly: false },
    { code: 'FINANCE', isActive: true, isProtected: false, systemAssignOnly: false },
    { code: 'OLD', isActive: false, isProtected: false, systemAssignOnly: false },
  ];
  assert.deepEqual(availableAssignmentRoles(roles, new Set(['TEAM'])), []);
  assert.deepEqual(availableAssignmentRoles(roles, new Set()).map((r) => r.code), ['TEAM']);
});

test('revocation eligibility excludes self, expired, revoked, protected, system and restricted roles', () => {
  const eligible = { id: 'assignment-id', revokedAt: null, validTo: null, role: { code: 'TEAM', isProtected: false } };
  assert.equal(isRevocableRole(eligible, 'actor', 'target'), true);
  assert.equal(isRevocableRole(eligible, 'same', 'same'), false);
  assert.equal(isRevocableRole({ ...eligible, revokedAt: new Date().toISOString() }, 'actor', 'target'), false);
  assert.equal(isRevocableRole({ ...eligible, validTo: new Date(Date.now() - 1000).toISOString() }, 'actor', 'target'), false);
  assert.equal(isRevocableRole({ ...eligible, role: { code: 'ADMIN', isProtected: false } }, 'actor', 'target'), false);
  assert.equal(isRevocableRole({ ...eligible, role: { code: 'TEAM', isProtected: true } }, 'actor', 'target'), false);
});

test('department controls require eligible ORG grant authority and reject self-target', () => {
  assert.equal(canManageDepartmentAccess({ eligible: true, capabilities: { 'rbac.department_grants.manage': ['ORG'] } }, 'actor', 'target'), true);
  assert.equal(canManageDepartmentAccess({ eligible: true, capabilities: { 'rbac.department_grants.manage': ['DEPARTMENT'] } }, 'actor', 'target'), false);
  assert.equal(canManageDepartmentAccess({ eligible: true, capabilities: { 'rbac.department_grants.manage': ['ORG'] } }, 'same', 'same'), false);
});
test('permission options intersect real permission catalogue with actor ORG capabilities', () => {
  assert.deepEqual(filterGrantablePermissionCodes(['tasks.view', 'finance.view', 'courses.view'], ['tasks.view', 'finance.view']), ['tasks.view']);
});
test('department grant activity honors start, expiry and revocation; revoked grants cannot be revoked again', () => {
  const now = Date.now();
  assert.equal(isActiveDepartmentGrant({ revokedAt: null, validFrom: new Date(now - 10).toISOString(), validTo: new Date(now + 1000).toISOString() }, now), true);
  assert.equal(isActiveDepartmentGrant({ revokedAt: null, validFrom: new Date(now - 2000).toISOString(), validTo: new Date(now - 1000).toISOString() }, now), false);
  assert.equal(canRevokeDepartmentGrant({ id: 'grant-uuid', revokedAt: null }, true, 'actor', 'target'), true);
  assert.equal(canRevokeDepartmentGrant({ id: 'grant-uuid', revokedAt: 'now' }, true, 'actor', 'target'), false);
});

test('ADMIN controls require server-approved ordinary roles, with no missing-policy fallback', () => {
  assert.equal(isApprovedAdminRole('EMPLOYEE', ['EMPLOYEE']), true);
  assert.equal(isApprovedAdminRole('HR', ['EMPLOYEE']), false);
  assert.equal(isApprovedAdminRole('EMPLOYEE', undefined), false);
  for (const code of ['FOUNDER', 'ADMIN', 'MEDIA', 'FINANCE']) assert.equal(isApprovedAdminRole(code, [code]), false);
});
