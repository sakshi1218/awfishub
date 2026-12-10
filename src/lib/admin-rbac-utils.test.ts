import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterAdminRolePermissions, groupAdminPermissionsByNamespace, searchAdminRoles, summarizeAdminRolePermissions, type AdminRole } from './admin-rbac-utils';

const roles: AdminRole[] = [
  { id: '1', name: 'Operations Admin', code: 'ADMIN', permissions: [{ code: 'employees.view', scope: 'ORG' }, { code: 'departments.view', scope: 'DEPARTMENT' }, { code: 'employees.manage', scope: 'ORG' }] },
  { id: '2', name: 'Trainer', code: 'TRAINER', permissions: [{ code: 'courses.view', scope: 'OWN' }] },
];

test('role search matches name and code case-insensitively and returns none for no match', () => {
  assert.deepEqual(searchAdminRoles(roles, 'operations').map((r) => r.code), ['ADMIN']);
  assert.deepEqual(searchAdminRoles(roles, 'trainer').map((r) => r.id), ['2']);
  assert.deepEqual(searchAdminRoles(roles, 'missing'), []);
  assert.equal(searchAdminRoles(roles, ' ').length, 2);
});

test('permission summary counts entries and unique returned scopes', () => {
  assert.deepEqual(summarizeAdminRolePermissions(roles[0].permissions), {
    permissionCount: 3, scopes: ['DEPARTMENT', 'ORG'], scopeCount: 2,
  });
  assert.deepEqual(summarizeAdminRolePermissions([]), { permissionCount: 0, scopes: [], scopeCount: 0 });
});

test('permission grouping uses code namespace and keeps returned permission entries', () => {
  assert.deepEqual(groupAdminPermissionsByNamespace(roles[0].permissions), [
    ['employees', [roles[0].permissions[0], roles[0].permissions[2]]],
    ['departments', [roles[0].permissions[1]]],
  ]);
});

test('permission search and scope filtering combine against actual entries', () => {
  assert.deepEqual(filterAdminRolePermissions(roles[0].permissions, 'EMPLOYEES', 'ORG').map((p) => p.code), ['employees.view', 'employees.manage']);
  assert.deepEqual(filterAdminRolePermissions(roles[0].permissions, '', 'DEPARTMENT').map((p) => p.code), ['departments.view']);
  assert.deepEqual(filterAdminRolePermissions(roles[0].permissions, 'absent'), []);
});
