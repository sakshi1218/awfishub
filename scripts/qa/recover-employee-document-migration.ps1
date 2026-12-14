[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$hostName = 'localhost'
$port = 5432
$database = 'awfishub_migration_check'
$owner = 'awfishub_dev'
$runtime = 'awfishub_t_app'
$migration = '20261219100000_hr_employee_documents'
$migrationFile = Join-Path (Get-Location) "prisma/migrations/$migration/migration.sql"
$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($n in $savedNames) { $saved[$n] = [Environment]::GetEnvironmentVariable($n,'Process') }
$tempSql = $null
$ownerPassword = $null
$runtimePassword = $null
$sqlStage = 0

function ConvertTo-DbUrl([string]$u,[string]$p) {
  return "postgresql://$([Uri]::EscapeDataString($u)):$([Uri]::EscapeDataString($p))@$hostName`:$port/$database`?schema=public"
}
function Invoke-Psql([string]$sql) {
  $script:sqlStage++
  Write-Host "SQL stage ${script:sqlStage}: executing local verification query."
  $out = $sql | & psql.exe -X -qAt -h $hostName -p $port -U $env:PGUSER -d $database -v ON_ERROR_STOP=1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "SQL stage ${script:sqlStage} failed (psql exit $code). Inspect PostgreSQL diagnostics above; credentials were not printed." }
  return [string]::Join([Environment]::NewLine,[string[]]@($out)).Trim()
}
function Assert-MigrationChecksums([string]$result,[int]$expected) {
  $rows = @($result -split "`r?`n" | Where-Object { $_ })
  if ($rows.Count -ne $expected) { throw "Expected $expected successful migration records; found $($rows.Count)." }
  foreach ($row in $rows) {
    $parts = $row.Split('|',2)
    if ($parts.Count -ne 2) { throw 'Migration history result was malformed.' }
    $path = Join-Path (Get-Location) "prisma/migrations/$($parts[0])/migration.sql"
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Applied migration source missing: $($parts[0])." }
    $actual = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -cne $parts[1].ToLowerInvariant()) { throw "Migration checksum mismatch: $($parts[0])." }
  }
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma/schema.prisma')) -or -not (Test-Path -LiteralPath $migrationFile -PathType Leaf)) { throw 'Run from the repository root with migration 35 present.' }
  if (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma.config.ts')) { throw 'Unexpected prisma.config.ts; inspect Prisma URL resolution before recovery.' }
  $dirs = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | ForEach-Object Name | Sort-Object)
  if ($dirs.Count -ne 35 -or $dirs[-1] -cne $migration) { throw 'Expected exactly migrations 1–35 with migration 35 last.' }

  $oc = Get-Credential -UserName $owner -Message "Local migration owner for $database only"
  if ($oc.UserName -cne $owner) { throw "Owner login must be $owner." }
  $rc = Get-Credential -UserName $runtime -Message 'Restricted local runtime login for post-deployment verification'
  if ($rc.UserName -cne $runtime) { throw "Runtime login must be $runtime." }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($oc.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($rc.Password)
  try { $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  $ownerUrl = ConvertTo-DbUrl $owner $ownerPassword
  $runtimeUrl = ConvertTo-DbUrl $runtime $runtimePassword
  $env:DATABASE_URL=$ownerUrl; $env:DIRECT_URL=$ownerUrl
  $env:PGHOST=$hostName; $env:PGPORT=[string]$port; $env:PGDATABASE=$database; $env:PGUSER=$owner; $env:PGPASSWORD=$ownerPassword
  Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue

  $identity = Invoke-Psql "SELECT current_database()||'|'||current_user||'|'||coalesce(host(inet_server_addr()),'<null>')||'|'||coalesce(inet_server_port()::text,'<null>');"
  if ($identity -cne "$database|$owner|127.0.0.1|$port" -and $identity -cne "$database|$owner|::1|$port") { throw "Refusing non-approved database identity: $identity" }
  foreach ($v in @('DATABASE_URL','DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($v,'Process'))
    $u = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    if ($uri.Host -cne $hostName -or $uri.Port -ne $port -or $uri.AbsolutePath -cne "/$database" -or $u -cne $owner) { throw "$v target validation failed." }
  }
  Write-Host "Verified local target $database on loopback:$port as $owner."

  $history = Invoke-Psql 'SELECT migration_name||''|''||checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  $successfulRows = @($history -split "`r?`n" | Where-Object { $_ })
  $successCount = $successfulRows.Count
  $unresolved = Invoke-Psql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  $successfulTarget = Invoke-Psql "SELECT count(*) FROM public.\"_prisma_migrations\" WHERE migration_name='$migration' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  $alreadyApplied = $false
  if ($successCount -eq 35 -and $unresolved -ceq '0' -and $successfulTarget -ceq '1') {
    Assert-MigrationChecksums $history 35
    $alreadyApplied = $true
    Write-Host 'Detected migration 35 already successfully applied; skipping resolve and deploy and verifying the complete resulting state.'
  } elseif ($successCount -eq 34 -and $unresolved -cin @('0','1') -and $successfulTarget -ceq '0') {
    Assert-MigrationChecksums $history 34
  } else {
    throw "Unexpected migration state: successful=$successCount unresolved=$unresolved targetSuccessful=$successfulTarget."
  }
  if (-not $alreadyApplied) {
  $unresolved = Invoke-Psql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($unresolved -ceq '1') {
  $failedSql = @'
SELECT migration_name||'|'||coalesce(applied_steps_count::text,'')||'|'||coalesce(rolled_back_at::text,'')||'|'||coalesce(finished_at::text,'')
FROM public."_prisma_migrations" WHERE migration_name='20261219100000_hr_employee_documents' AND finished_at IS NULL AND rolled_back_at IS NULL;
'@
  $failed = Invoke-Psql $failedSql
  if ($failed -cne "$migration|0||") { throw 'Failed migration record is not the expected zero-step unresolved record.' }
  $logsSql = @'
SELECT coalesce(logs,'') FROM public."_prisma_migrations" WHERE migration_name='20261219100000_hr_employee_documents' AND finished_at IS NULL AND rolled_back_at IS NULL;
'@
  $logs = Invoke-Psql $logsSql
  Write-Host 'Failed migration 35 record found with zero applied steps. Stored diagnostic is available in the local database.'

  $rollback = Invoke-Psql @'
SELECT (to_regclass('public."EmployeeDocument"') IS NULL
 AND to_regprocedure('public.awfishub_employee_document_guard()') IS NULL
 AND to_regprocedure('public.awfishub_employee_document_audit_guard()') IS NULL
 AND NOT EXISTS (SELECT 1 FROM public."Permission" WHERE "code" IN ('documents.view','documents.view_own'))
 AND NOT EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE p."code" IN ('documents.view','documents.view_own'))
 AND (SELECT count(*) FROM public."AdminRoleDelegationPolicy")=1
 AND EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy"))::text;
'@
  if ($rollback -cne 'true') { throw 'Migration 35 rollback completeness check failed; database state was not changed.' }
  $baseline = Invoke-Psql @'
SELECT (string_agg(p."code"||':'||rp."scope",',' ORDER BY p."code" COLLATE "C")='departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'
 AND (SELECT count(*) FROM public."RolePermission" rp2 JOIN public."Role" r ON r."id"=rp2."roleId" WHERE r."code"='EMPLOYEE')=
     (SELECT count(*) FROM public."RolePermission" rp3 JOIN public."Role" r ON r."id"=rp3."roleId" WHERE r."code"='EMPLOYEE')
 AND EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND (SELECT count(*) FROM public."AdminRoleDelegationPolicy")=1
 AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy"))::text
FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='ADMIN';
'@
  if ($baseline -cne 'true') { throw 'Existing Administrator or delegation baseline is not intact.' }
  $employeeFingerprint = Invoke-Psql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');"
  if ($employeeFingerprint -cnotmatch '^[0-9a-f]{64}$') { throw 'EMPLOYEE delegation fingerprint has an invalid format; refusing SQL comparison.' }

  # A diagnostic copy uses the real SQL, but replaces COMMIT with an explicit deferred-constraint flush and rollback.
  $sql = [IO.File]::ReadAllText($migrationFile)
  if ([regex]::Matches($sql,'(?im)^COMMIT;\s*$').Count -ne 1) { throw 'Migration 35 must contain exactly one COMMIT boundary.' }
  $sql = [regex]::Replace($sql,'(?im)^COMMIT;\s*$','SET CONSTRAINTS ALL IMMEDIATE;' + [Environment]::NewLine + 'ROLLBACK;')
  $tempSql = Join-Path ([IO.Path]::GetTempPath()) (('awfishub-m35-diagnostic-' + [Guid]::NewGuid().ToString('N')) + '.sql')
  [IO.File]::WriteAllText($tempSql,$sql,(New-Object System.Text.UTF8Encoding($false)))
  $diag = Get-Content -LiteralPath $tempSql -Raw
  Write-Host 'SQL stage diagnostic: executing the corrected migration as a rollback-only transaction, including deferred constraint checks.'
  $diag | & psql.exe -X -qAt -h $hostName -p $port -U $env:PGUSER -d $database -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw "Corrected migration rollback-only diagnostic failed (psql exit $LASTEXITCODE). No migration resolution was attempted." }
  if ((Invoke-Psql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');") -cne $employeeFingerprint) { throw 'Rollback-only diagnostic changed the EMPLOYEE fingerprint.' }
  $postDiagnosticSql = @'
SELECT (to_regclass('public."EmployeeDocument"') IS NULL AND NOT EXISTS (SELECT 1 FROM public."Permission" WHERE "code"='documents.view'))::text;
'@
  if ((Invoke-Psql $postDiagnosticSql) -cne 'true') { throw 'Rollback-only diagnostic did not leave the schema rolled back.' }

  $confirm = Read-Host 'Type RECOVER-AND-APPLY-LOCAL-MIGRATION-35 to resolve and apply migration 35 to this verified local database'
  if ($confirm -cne 'RECOVER-AND-APPLY-LOCAL-MIGRATION-35') { throw 'Confirmation did not match; failed migration remains unresolved.' }
  & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate resolve --rolled-back $migration
  if ($LASTEXITCODE -ne 0) { throw "Prisma migrate resolve failed with exit code $LASTEXITCODE." }
  & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate deploy
  if ($LASTEXITCODE -ne 0) { throw "Prisma migrate deploy failed with exit code $LASTEXITCODE." }
  }
  }

  $post = Invoke-Psql 'SELECT migration_name||''|''||checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  Assert-MigrationChecksums $post 35
  $verify = Invoke-Psql @'
SELECT (EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid='public."EmployeeDocument"'::regclass AND c.relrowsecurity AND c.relforcerowsecurity)
 AND pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','SELECT,INSERT,UPDATE')
 AND NOT pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','DELETE')
 AND EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname='EmployeeDocument_require_audit' AND tgdeferrable AND tginitdeferred)
 AND NOT EXISTS (SELECT 1 FROM public."Permission" WHERE "code"='documents.view_own')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='HR' AND p."code"='documents.view' AND rp."scope"='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='HR' AND p."code"='documents.manage' AND rp."scope"='ORG')
 AND NOT EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='ADMIN' AND p."code" LIKE 'documents.%')
 AND (SELECT count(*) FROM public."AdminRoleDelegationPolicy")=1
 AND EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND public.awfishub_admin_role_permission_hash('EMPLOYEE')='__EMPLOYEE_FINGERPRINT__')::text;
'@
  if (-not $employeeFingerprint) { $employeeFingerprint = Invoke-Psql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');" }
  if ($employeeFingerprint -cnotmatch '^[0-9a-f]{64}$') { throw 'EMPLOYEE delegation fingerprint has an invalid format.' }
  if ([regex]::Matches($verify,'__EMPLOYEE_FINGERPRINT__').Count -ne 1) { throw 'Post-deployment fingerprint comparison placeholder is missing or duplicated.' }
  $verify = $verify.Replace('__EMPLOYEE_FINGERPRINT__',$employeeFingerprint)
  if ((Invoke-Psql $verify) -cne 'true') { throw 'Post-deployment document security or Administrator policy verification failed.' }
  $env:PGUSER=$runtime; $env:PGPASSWORD=$runtimePassword
  if ((Invoke-Psql "SELECT current_database()||'|'||current_user||'|'||pg_catalog.pg_has_role(current_user,'awfishub_app','member')::text;") -cne "$database|$runtime|true") { throw 'Restricted runtime verification failed.' }
  Write-Host 'PASS: migration 35 recovered and applied locally; Admin and document security checks passed.'
} finally {
  foreach ($n in $savedNames) { [Environment]::SetEnvironmentVariable($n,$saved[$n],'Process') }
  if ($tempSql -and (Test-Path -LiteralPath $tempSql)) { Remove-Item -LiteralPath $tempSql -Force }
  $ownerPassword=$null; $runtimePassword=$null; $ownerUrl=$null; $runtimeUrl=$null
}
