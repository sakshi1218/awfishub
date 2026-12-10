import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p: string) => readFileSync(p, 'utf8');
const sql = read('prisma/migrations/20261213110000_admin_minimal_catalogue/migration.sql');
test('minimal ADMIN catalogue has exact five-scope postcondition and scoped deletion', () => {
  assert.match(sql, /WHERE rp\."roleId" = admin_id AND p\."id" = rp\."permissionId"/);
  assert.match(sql, /ARRAY\['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG'\]/);
  assert.match(sql, /EXISTS \(SELECT 1 FROM public\."AdminDepartmentPermissionPolicy"\)/);
  assert.match(sql, /awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
});
test('both department guards require the narrowed ADMIN capability', () => {
  assert.match(sql, /awfishub_admin_holds_org_code\(actor_id, 'rbac.department_grants.manage'\)/);
  for (const actor of ['grantedById', 'revokedById']) assert.ok(sql.includes(`awfishub_admin_holds_org_code(NEW."${actor}", 'rbac.department_grants.manage')`));
  assert.match(sql, /ELSE rbac_holds_code\(NEW\."grantedById", 'rbac.grants.manage'\) END/);
});
test('direct and bundle delegation denied for ADMIN on both insert and update', () => {
  for (const table of ['EmployeePermissionGrant', 'EmployeeBundleGrant']) assert.ok(sql.includes(`BEFORE INSERT OR UPDATE ON public."${table}"`));
  assert.match(sql, /public.awfishub_is_admin_actor\(actor_id\)/);
  assert.match(sql, /existing ADMIN-created direct or bundle grants require review/);
});
test('policy UI has no legacy role fallback or department mutation controls', () => {
  const ui = read('src/components/admin/AdminEmployeeAccess.tsx');
  assert.match(ui, /fetch\('\/api\/rbac\/admin-delegation-policy'/);
  assert.match(ui, /isApprovedAdminRole\(role.code, approved\)/);
  assert.match(ui, /isApprovedAdminRole\(r.role.code, approved\)/);
  assert.doesNotMatch(ui, /submitDepartmentGrant|submitDepartmentRevocation/);
  const service = read('src/lib/ops/rbac-admin.ts');
  assert.match(service, /p\."definitionHash" = public.awfishub_admin_role_permission_hash/);
  assert.match(service, /select: \{ id: true, name: true, isActive: true \}/);
});
