import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const script = readFileSync(join(process.cwd(), 'scripts/qa/deploy-hr-migrations-35-36.ps1'), 'utf8');

test('HR 35/36 deployment is opt-in and requires typed approval before cloud credentials or connection', () => {
  const noDeploy = script.indexOf('if (-not $Deploy)');
  const typedApproval = script.indexOf("Read-Host \"Type DEPLOY-SUPABASE-HR-MIGRATIONS-35-36");
  const credentials = script.indexOf('Get-Credential -UserName $ownerUsername');
  const cloudPsql = script.indexOf('function Invoke-CloudPsql');
  assert.ok(noDeploy >= 0 && typedApproval > noDeploy && credentials > typedApproval && cloudPsql >= 0);
  assert.match(script, /confirmation -cne 'DEPLOY-SUPABASE-HR-MIGRATIONS-35-36'/);
});

test('deployment pins migration 34-36 checksums and only accepts ordered migrations 35 then 36 after 34 successes', () => {
  for (const value of [
    '20261218100000_hr_holiday_management',
    '6727dd9abadeac731dafa9e44c5310712fc658295e632e0c4cadd80815f616ee',
    '20261219100000_hr_employee_documents',
    '54f45dd91420cc56f5e85c89645741246529e9d07b1e9a335e75388a94b00365',
    '20261220100000_admin_department_management_permission',
    'a20e4e04be213eb5108aa78d38f05e91ff0869860ba1a80187ee27cbdbbff12b',
  ]) assert.ok(script.toLowerCase().includes(value.toLowerCase()), `missing pinned value: ${value}`);
  assert.match(script, /\$rows\.Count -ne 34/);
  assert.match(script, /\$pending\[0\] -cne \$migration35 -or \$pending\[1\] -cne \$migration36/);
  assert.match(script, /\$postRows\.Count -ne 36/);
  assert.match(script, /Assert-Checksums \$history/);
  assert.match(script, /Assert-Checksums \$postHistory/);
});

test('deployment verifies the backup, six ADMIN permissions, EMPLOYEE fingerprint and environment cleanup', () => {
  assert.match(script, /'--schema=public'/);
  assert.match(script, /\$pgRestore --list \$backupPath/);
  assert.match(script, /departments\.manage:ORG,employees\.view:ORG/);
  assert.match(script, /awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
  assert.match(script, /acl\.grantee=0 AND acl\.privilege_type/);
  assert.match(script, /finally \{[\s\S]*SetEnvironmentVariable/);
  assert.doesNotMatch(script, /storage\.buckets|EmployeeDocumentStorage/);
});

test('an already-applied 36-migration cloud state verifies without calling migrate deploy again', () => {
  const branch = script.match(/if \(\$rows\.Count -eq 36\) \{[\s\S]*?\n  \}/)?.[0];
  assert.ok(branch, '36-success branch must exist');
  assert.match(branch, /Verify-PostDeployment/);
  assert.doesNotMatch(branch, /migrate deploy|pgDump|Get-Credential/);
  assert.ok(script.indexOf('Assert-Checksums $history') < script.indexOf('if ($rows.Count -eq 36)'), 'all existing migration checksums are verified before branching');
  assert.ok(script.indexOf("if ($unresolved -cne '0')") < script.indexOf('if ($rows.Count -eq 36)'), 'unresolved migration records are rejected before branching');
  const verifier = script.match(/function Verify-PostDeployment\([\s\S]*?\n\}/)?.[0];
  assert.ok(verifier, 'shared post-deployment verifier must exist');
  assert.doesNotMatch(verifier, /migrate deploy|pgDump|INSERT INTO|UPDATE public|DELETE FROM/);
});

test('all cloud clients use the approved Supabase session pooler identity and TLS', () => {
  assert.match(script, /\$projectHost = 'aws-1-ap-southeast-1\.pooler\.supabase\.com'/);
  assert.match(script, /\$poolerPort = 5432/);
  assert.match(script, /\$ownerUsername = "awfishub_owner\.\$projectRef"/);
  assert.match(script, /\$backupUsername = "postgres\.\$projectRef"/);
  assert.match(script, /\$env:PGHOST = \$projectHost; \$env:PGPORT = \[string\]\$poolerPort/);
  assert.match(script, /\$env:PGUSER = \$ownerUsername/);
  assert.match(script, /\$env:PGUSER = \$backupUsername/);
  assert.match(script, /psql\.exe -X -qAt -h \$projectHost -p \$poolerPort -U \$env:PGUSER -d \$databaseName/);
  assert.match(script, /--username=\$backupUsername/);
  assert.match(script, /ConvertTo-DirectUrl \$ownerUsername \$ownerPassword/);
  assert.match(script, /\$env:DIRECT_URL = \$env:DATABASE_URL/);
  assert.match(script, /--port=\$poolerPort/);
  assert.match(script, /PGSSLMODE = 'require'/);
  assert.match(script, /\$query\['sslmode'\] -cne 'require'/);
  assert.doesNotMatch(script, /pooler\.supabase\.com.*6543|\$poolerPort\s*=\s*6543/);
  assert.match(script, /sslmode=require/);
});
