import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const migrationPath = join(process.cwd(), 'prisma/migrations/20261213100000_admin_delegation_policy/migration.sql');
const schemaPath = join(process.cwd(), 'prisma/schema.prisma');
const migration = () => readFileSync(migrationPath, 'utf8').replace(/\r\n/g, '\n');
const schema = () => readFileSync(schemaPath, 'utf8').replace(/\r\n/g, '\n');
const approvedEmployeeDefinition = [
  'attendance.checkin:OWN:false', 'attendance.correction.request:OWN:false', 'attendance.view:OWN:false',
  'assets.view_own:OWN:false', 'dailyreports.submit:OWN:false', 'dailyreports.view:OWN:false',
  'departments.view:OWN:false', 'documents.upload_own:OWN:false', 'employees.view:OWN:false',
  'leave.cancel_own:OWN:false', 'leave.request:OWN:false', 'leave.view:OWN:false', 'media.view:ORG:false',
  'meetings.view:OWN:false', 'notifications.view_own:OWN:false', 'projects.propose:OWN:false',
  'projects.view:OWN:false', 'tasks.update_assigned:OWN:false', 'tasks.view:OWN:false',
].sort().join('\n');

test('delegation policy schema stores role definition fingerprints and an empty department allowlist', () => {
  const sql = migration();
  const prisma = schema();
  assert.match(prisma, /model AdminRoleDelegationPolicy\s*\{[\s\S]*?definitionHash\s+String\s+@db\.Char\(64\)/);
  assert.match(prisma, /model AdminDepartmentPermissionPolicy\s*\{/);
  assert.equal((sql.match(/INSERT INTO public\."AdminRoleDelegationPolicy"/g) ?? []).length, 1);
  assert.match(sql, /INSERT INTO public\."AdminRoleDelegationPolicy"[\s\S]*?'EMPLOYEE'/);
  const approvedHash = createHash('sha256').update(approvedEmployeeDefinition, 'utf8').digest('hex');
  const seededHash = sql.match(/VALUES \('EMPLOYEE', '([0-9a-f]{64})'\)/)?.[1];
  assert.equal(seededHash, approvedHash);
  assert.match(sql, /p\."isSensitive"::text/);
  assert.match(sql, /ORDER BY p\."code" COLLATE "C"/);
  assert.doesNotMatch(sql, /INSERT INTO public\."AdminDepartmentPermissionPolicy"/);
});

test('ADMIN role approval is bound to the exact permission-code-and-scope fingerprint', () => {
  const sql = migration();
  assert.match(sql, /string_agg\([\s\S]*?p\."code"[\s\S]*?rp\."scope"[\s\S]*?ORDER BY p\."code"/);
  assert.match(sql, /sha256\(/);
  assert.match(sql, /approved_hash IS DISTINCT FROM public\.awfishub_admin_role_permission_hash\(role_row\."code"\)/);
  assert.match(sql, /approved ADMIN delegation permission\/scope definition changed/);
});

test('ADMIN assignments and revocations use one exact-role allowlist with no mixed-role fallback', () => {
  const sql = migration();
  assert.match(sql, /CREATE FUNCTION public\.awfishub_is_admin_actor/);
  assert.match(sql, /public\.awfishub_is_admin_actor\(actor_id\)/);
  assert.match(sql, /CREATE FUNCTION public\.awfishub_was_admin_actor_at/);
  assert.match(sql, /AdminRoleDelegationPolicy/);
  assert.match(sql, /rbac.roles.assign/);
  assert.match(sql, /(?:public\.)?rbac_assert_eligible\(actor_id, CASE WHEN TG_OP = 'INSERT' THEN 'assigner' ELSE 'revoker' END\)/);
  assert.match(sql, /awfishub_admin_holds_org_code\(actor_id, 'rbac\.roles\.assign'\)/);
  assert.match(sql, /NEW\."employeeId"\s*=\s*actor_id/);
  assert.match(sql, /systemAssignOnly/);
  assert.match(sql, /isProtected/);
  assert.match(sql, /FINANCE/);
  assert.match(sql, /awfishub_is_finance_delegate\(actor_id\)/);
  assert.match(sql, /FINANCE role assignment and revocation require Founder or ELEVATED_DIRECTOR authority/);
});

test('department grants fail closed unless their permission is explicitly approved', () => {
  const sql = migration();
  const departmentGuard = sql.match(/CREATE FUNCTION public\.awfishub_admin_department_delegation_guard\(\)[\s\S]*?AS \$\$([\s\S]*?)END \$\$/)?.[1];
  assert.ok(departmentGuard, 'department grant and revocation guard must exist');
  assert.match(sql, /AdminDepartmentPermissionPolicy/);
  assert.match(departmentGuard, /IF TG_OP = 'INSERT' THEN[\s\S]*?NEW\."grantedById"[\s\S]*?ELSE[\s\S]*?NEW\."revokedById"[\s\S]*?END IF;/);
  assert.match(departmentGuard, /department permission %s is not approved for ADMIN delegation/);
  assert.match(departmentGuard, /IF NOT EXISTS \([\s\S]*?AdminDepartmentPermissionPolicy[\s\S]*?\) THEN[\s\S]*?department permission %s is not approved for ADMIN delegation/);
  assert.match(sql, /rbac\.grants\.manage/);
  assert.match(sql, /awfishub_is_admin_actor\(actor_id\)/);
  assert.match(sql, /awfishub_admin_holds_org_code\(actor_id, 'rbac\.grants\.manage'\)/);
  assert.match(sql, /permission_row\."code" LIKE 'rbac\.%'/);
  assert.match(sql, /Finance permissions may be granted only by Founder or ELEVATED_DIRECTOR/);
});

test('policy records are read-only to application roles and RLS remains fail-closed', () => {
  const sql = migration();
  assert.match(sql, /pg_has_role\(session_user, table_owner, 'MEMBER'\)/);
  assert.match(sql, /current_setting\('awfishub\.rbac_catalog_change', true\)/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /GRANT SELECT ON TABLE public\."AdminRoleDelegationPolicy"/);
  assert.match(sql, /REVOKE ALL ON TABLE public\."AdminRoleDelegationPolicy", public\."AdminDepartmentPermissionPolicy" FROM PUBLIC/);
  assert.match(sql, /INSERT|UPDATE|DELETE|TRUNCATE/);
  assert.match(sql, /awfishub_app/);
  assert.match(sql, /awfishub_operator/);
  assert.match(sql, /pg_has_role\(app_oid, owner_oid, 'MEMBER'\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.awfishub_admin_role_permission_hash/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION[\s\S]*awfishub_was_admin_actor_at/);
  assert.doesNotMatch(sql, /SECURITY\s+DEFINER/i);
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im);
});

test('migration preflight rejects legacy active ADMIN delegations outside the new policy without rewriting them', () => {
  const sql = migration();
  assert.match(sql, /out-of-policy active ADMIN role assignments/);
  assert.match(sql, /out-of-policy active ADMIN department grants/);
  assert.match(sql, /RAISE EXCEPTION/);
  assert.doesNotMatch(sql, /UPDATE public\."EmployeeRole"/);
  assert.doesNotMatch(sql, /UPDATE public\."DepartmentAccessGrant"/);
  assert.doesNotMatch(sql, /DELETE FROM public\."EmployeeRole"/);
  assert.doesNotMatch(sql, /DELETE FROM public\."DepartmentAccessGrant"/);
});

test('role and department access changes require a matching RBAC audit row in the same transaction', () => {
  const sql = migration();
  assert.match(sql, /CREATE CONSTRAINT TRIGGER[\s\S]*"EmployeeRole_require_audit"[\s\S]*DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql, /CREATE CONSTRAINT TRIGGER[\s\S]*"DepartmentAccessGrant_require_audit"[\s\S]*DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql, /RBAC_ROLE_ASSIGN/);
  assert.match(sql, /RBAC_ROLE_REVOKE/);
  assert.match(sql, /RBAC_DEPARTMENT_GRANT/);
  assert.match(sql, /RBAC_DEPARTMENT_REVOKE/);
  assert.match(sql, /xmin/);
  assert.match(sql, /AuditLog/);
  assert.match(sql, /awfishub_was_admin_actor_at\(actor_id/);
});
