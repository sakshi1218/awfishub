import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const script = readFileSync(join(process.cwd(), 'scripts/qa/test-employee-document-migration.ps1'), 'utf8');

test('HR migration local verification targets only localhost and supports the 34 to 36 ordered resume path', () => {
  assert.match(script, /\$expectedHost = 'localhost'/);
  assert.match(script, /\$expectedDatabase = 'awfishub_migration_check'/);
  assert.match(script, /\$targetMigration = '20261219100000_hr_employee_documents'/);
  assert.match(script, /\$dirs\.Count -ne 36/);
  assert.match(script, /\$rows\.Count -notin @\(34,35,36\)/);
  assert.match(script, /Assert-Checksums \$history/);
  assert.match(script, /Type APPLY-LOCAL-HR-MIGRATIONS-35-36/);
  assert.match(script, /\$postRows\.Count -ne 36/);
  assert.match(script, /DATABASE_URL/);
  assert.match(script, /DIRECT_URL/);
  assert.match(script, /\$sql \| & psql\.exe -X -qAt/);
  assert.match(script, /finally \{[\s\S]*SetEnvironmentVariable/);
});

test('local verification checks EmployeeDocument RLS, runtime privilege boundary, RBAC and audit prerequisites', () => {
  assert.match(script, /EmployeeDocument"'\,'SELECT,INSERT,UPDATE'/);
  assert.match(script, /EmployeeDocument"'\,'DELETE'/);
  assert.match(script, /relforcerowsecurity/);
  assert.match(script, /documents\.view/);
  assert.match(script, /documents\.manage/);
  assert.match(script, /NOT EXISTS \(SELECT 1 FROM public\."Permission" p WHERE p\.code='documents\.view_own'\)/);
  assert.match(script, /Administrator six-permission policy differs/);
  assert.match(script, /private employee-documents bucket separately/);
  assert.match(script, /has_function_privilege\('public','public\.awfishub_employee_document_audit_guard\(\)','EXECUTE'\)/);
  assert.doesNotMatch(script, /has_function_privilege\('PUBLIC'/);
  assert.match(script, /acl\.grantee=0 AND acl\.privilege_type/);
});
