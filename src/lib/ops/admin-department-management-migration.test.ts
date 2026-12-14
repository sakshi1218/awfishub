import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const migration = read('prisma/migrations/20261220100000_admin_department_management_permission/migration.sql');

test('ADMIN department management migration upgrades five permissions to exactly six ORG permissions', () => {
  assert.match(migration, /Run after migration 35/);
  assert.match(migration, /ARRAY\[[\s\S]*?'rbac\.view:ORG'[\s\S]*?\]::text\[\]/);
  assert.match(migration, /VALUES \(admin_id, permission_id, 'ORG'\)/);
  assert.match(migration, /ARRAY\[[\s\S]*?'departments\.manage:ORG'[\s\S]*?'rbac\.view:ORG'[\s\S]*?\]::text\[\]/);
  assert.match(migration, /changed_rows <> 1/);
  assert.doesNotMatch(migration, /INSERT INTO public\."Permission"|UPDATE public\."RolePermission"|DELETE FROM public\."RolePermission"/);
});

test('ADMIN role delegation restrictions and EMPLOYEE fingerprint remain unchanged', () => {
  assert.match(migration, /count\(\*\) FROM public\."AdminRoleDelegationPolicy"\) <> 1/);
  assert.match(migration, /"roleCode" = 'EMPLOYEE'[\s\S]*?"definitionHash" = public\.awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
  assert.match(migration, /EXISTS \(SELECT 1 FROM public\."AdminDepartmentPermissionPolicy"\)/);
  assert.doesNotMatch(migration, /INSERT INTO public\."AdminRoleDelegationPolicy"|UPDATE public\."AdminRoleDelegationPolicy"|DELETE FROM public\."AdminRoleDelegationPolicy"|AdminDepartmentPermissionPolicy"\s*\(/);
  const historicalAdminBaseline = read('prisma/migrations/20261219100000_hr_employee_documents/migration.sql');
  assert.match(historicalAdminBaseline, /expected exactly five|Administrator permissions changed/);
});

test('Admin catalogue reads through departments.catalogue.view metadata endpoint', () => {
  const component = read('src/components/admin/AdminDepartmentCatalogue.tsx');
  assert.match(component, /fetch\('\/api\/departments\/catalogue'/);
  assert.match(component, /fetch\('\/api\/departments', \{ method: 'POST'/);
  assert.doesNotMatch(component, /fetch\('\/api\/departments', \{ credentials/);
});
