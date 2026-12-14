import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const script = readFileSync(join(process.cwd(), 'scripts/qa/deploy-holiday-management.ps1'), 'utf8');

test('Supabase deployment requires an explicit switch and typed confirmation before connecting', () => {
  const switchIndex = script.indexOf('if (-not $Deploy)');
  const connectIndex = script.indexOf('Get-Credential -UserName');
  assert.ok(switchIndex >= 0 && connectIndex > switchIndex);
  assert.match(script, /DEPLOY-SUPABASE-HOLIDAY-MIGRATION/);
  assert.match(script, /if \(\$confirmation -cne 'DEPLOY-SUPABASE-HOLIDAY-MIGRATION'\)/);
});

test('deployment pins migration 34 and requires exactly the prior 33-success baseline', () => {
  assert.match(script, /20261218100000_hr_holiday_management/);
  assert.match(script.toLowerCase(), /6727dd9abadeac731dafa9e44c5310712fc658295e632e0c4cadd80815f616ee/);
  assert.match(script, /\$migrationRows.Count -ne 33/);
  assert.match(script, /\$pending\[0\] -cne \$targetMigration/);
  assert.match(script, /Assert-Checksums \$history/);
  assert.match(script, /Assert-Checksums \$postHistory/);
});

test('backup uses postgres for the full public schema and validates invitation delivery table data', () => {
  assert.match(script, /\$env:PGUSER = 'postgres'; \$env:PGPASSWORD = \$backupPassword/);
  assert.match(script, /'--schema=public'/);
  assert.doesNotMatch(script, /--enable-row-security/);
  assert.match(script, /& \$pgRestore --list \$backupPath/);
  assert.match(script, /TABLE DATA\\s\+public\\s\+EmployeeInvitationDelivery/);
});

test('runtime holiday protections and administrator policy are verified after migration', () => {
  for (const fragment of ['Holiday_date_normalized_name_key','Holiday_require_audit','holidays.view','holidays.manage', 'awfishub_app', 'awfishub_owner']) {
    assert.ok(script.includes(fragment), `missing required verification: ${fragment}`);
  }
  assert.ok(script.includes('departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'));
  assert.match(script, /awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
  assert.match(script, /finally \{[\s\S]*foreach \(\$name in \$savedNames\)/);
});
