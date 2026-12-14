[CmdletBinding()]
param([switch]$ApplyLocal)

$ErrorActionPreference = 'Stop'
$expectedHost = 'localhost'
$expectedPort = 5432
$expectedDatabase = 'awfishub_migration_check'
$expectedOwner = 'awfishub_dev'
$expectedRuntime = 'awfishub_t_app'
$targetMigration = '20261219100000_hr_employee_documents'
$nextMigration = '20261220100000_admin_department_management_permission'
$targetChecksum = '54f45dd91420cc56f5e85c89645741246529e9d07b1e9a335e75388a94b00365'
$nextChecksum = 'a20e4e04be213eb5108aa78d38f05e91ff0869860ba1a80187ee27cbdbbff12b'
$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerPassword = $null
$runtimePassword = $null

function ConvertTo-LocalUrl([string]$userName, [string]$password) {
  $userPart = [Uri]::EscapeDataString($userName)
  $passwordPart = [Uri]::EscapeDataString($password)
  return "postgresql://${userPart}:${passwordPart}@$expectedHost`:$expectedPort/$expectedDatabase`?schema=public"
}

function Invoke-LocalPsql([string]$sql) {
  $output = $sql | & psql.exe -X -qAt -h $expectedHost -p $expectedPort -U $env:PGUSER -d $expectedDatabase -v ON_ERROR_STOP=1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "Local PostgreSQL verification failed (psql exit $code)." }
  return [string]::Join([Environment]::NewLine, [string[]]@($output)).Trim()
}

function Assert-Checksums([string]$history) {
  foreach ($row in @($history -split "`r?`n" | Where-Object { $_ })) {
    $parts = $row.Split('|', 2)
    if ($parts.Count -ne 2) { throw 'Migration history returned an unexpected row.' }
    $file = Join-Path (Get-Location) "prisma/migrations/$($parts[0])/migration.sql"
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Applied migration source is missing: $($parts[0])." }
    $checksum = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($checksum -cne $parts[1].ToLowerInvariant()) { throw "Applied migration checksum differs: $($parts[0])." }
  }
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma/schema.prisma'))) { throw 'Run this script from the AWfisHub repository root.' }
  if (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma.config.ts')) { throw 'Unexpected prisma.config.ts is present; inspect Prisma target resolution before continuing.' }
  $dirs = @(Get-ChildItem -LiteralPath (Join-Path (Get-Location) 'prisma/migrations') -Directory | ForEach-Object Name | Sort-Object)
  if ($dirs.Count -ne 36 -or $dirs[-2] -cne $targetMigration -or $dirs[-1] -cne $nextMigration) { throw 'Expected exactly migrations 1–36 with migration 35 followed by migration 36.' }
  foreach ($pinned in @([pscustomobject]@{ Name = $targetMigration; Checksum = $targetChecksum }, [pscustomobject]@{ Name = $nextMigration; Checksum = $nextChecksum })) {
    $file = Join-Path (Get-Location) "prisma/migrations/$($pinned.Name)/migration.sql"
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $pinned.Checksum) { throw "Pinned migration checksum differs: $($pinned.Name)." }
  }

  $ownerCredential = Get-Credential -UserName $expectedOwner -Message "Local migration owner for $expectedDatabase only"
  if ($ownerCredential.UserName -cne $expectedOwner) { throw "Owner login must be $expectedOwner." }
  $runtimeCredential = Get-Credential -UserName $expectedRuntime -Message 'Local restricted runtime login for smoke checks'
  if ($runtimeCredential.UserName -cne $expectedRuntime) { throw "Runtime login must be $expectedRuntime." }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) } }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password)
  try { $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) } }

  $ownerUrl = ConvertTo-LocalUrl $expectedOwner $ownerPassword
  $runtimeUrl = ConvertTo-LocalUrl $expectedRuntime $runtimePassword
  $env:DATABASE_URL = $ownerUrl
  $env:DIRECT_URL = $ownerUrl
  $env:PGHOST = $expectedHost; $env:PGPORT = [string]$expectedPort; $env:PGDATABASE = $expectedDatabase
  $env:PGUSER = $expectedOwner; $env:PGPASSWORD = $ownerPassword; Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue

  $identity = Invoke-LocalPsql @'
SELECT current_database() || '|' || current_user || '|'
  || coalesce(host(inet_server_addr()),'<null>') || '|'
  || coalesce(inet_server_port()::text,'<null>');
'@
  $identityFields = @(([string]$identity -split '\|', 4) | ForEach-Object { $_.Trim() })
  if ($identityFields.Count -ne 4) { throw 'Connected database identity query returned an unexpected result shape.' }
  $actualDatabase = $identityFields[0]
  $actualUser = $identityFields[1]
  $actualAddress = $identityFields[2]
  $actualPort = $identityFields[3]
  if ($actualDatabase -cne $expectedDatabase -or $actualUser -cne $expectedOwner -or
      $actualAddress -notin @('127.0.0.1','::1') -or $actualPort -cne [string]$expectedPort) {
    throw "Connected database identity mismatch: database=$actualDatabase user=$actualUser address=$actualAddress port=$actualPort. Expected database=$expectedDatabase user=$expectedOwner address=127.0.0.1 or ::1 port=$expectedPort."
  }
  Write-Host "Connected target verified: database=$actualDatabase user=$actualUser address=$actualAddress port=$actualPort."
  foreach ($varName in @('DATABASE_URL','DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($varName, 'Process'))
    $userName = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    if ($uri.Host -cne $expectedHost -or $uri.Port -ne $expectedPort -or $uri.AbsolutePath -cne "/$expectedDatabase" -or $userName -cne $expectedOwner) { throw "$varName does not target the approved local database with $expectedOwner." }
    Write-Host "$varName validated: user=$userName host=$($uri.Host) port=$($uri.Port) database=$expectedDatabase."
  }

  $history = Invoke-LocalPsql 'SELECT migration_name || ''|'' || checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  $rows = @($history -split "`r?`n" | Where-Object { $_ })
  if ($rows.Count -notin @(34,35,36)) { throw "Expected migration baseline 34, 35 or 36; found $($rows.Count)." }
  Assert-Checksums $history
  $unresolved = Invoke-LocalPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved migration records." }
  $appliedNames = @($rows | ForEach-Object { $_.Split('|', 2)[0] })
  if ($rows.Count -lt 36) {
    $pending = @($dirs | Where-Object { $_ -notin $appliedNames })
    $expectedPending = if ($rows.Count -eq 34) { @($targetMigration,$nextMigration) } else { @($nextMigration) }
    if ($pending.Count -ne $expectedPending.Count -or (Compare-Object $pending $expectedPending)) { throw "Pending migrations must continue in order: $($expectedPending -join ', ')." }
    $adminBefore = Invoke-LocalPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
    if ($adminBefore -cne 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'Expected the five-permission ADMIN baseline before migration 36.' }
    if (-not $ApplyLocal) { throw 'Migrations 35 and 36 are prepared but not applied. Re-run with -ApplyLocal to authorize applying pending migrations to the verified localhost database.' }
    $applyDescription = if ($rows.Count -eq 34) { 'apply migrations 35 and 36 in order' } else { 'apply pending migration 36 only; migration 35 remains applied' }
    $confirmation = Read-Host "Type APPLY-LOCAL-HR-MIGRATIONS-35-36 to $applyDescription"
    if ($confirmation -cne 'APPLY-LOCAL-HR-MIGRATIONS-35-36') { throw 'Local migration confirmation did not match; nothing was applied.' }
    & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate deploy
    if ($LASTEXITCODE -ne 0) { throw "Prisma migration deploy failed with exit code $LASTEXITCODE." }
  } elseif ($targetMigration -notin $appliedNames -or $nextMigration -notin $appliedNames) { throw '36 successful migration records exist but migration 35 or 36 is absent.' }

  $postHistory = Invoke-LocalPsql 'SELECT migration_name || ''|'' || checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  $postRows = @($postHistory -split "`r?`n" | Where-Object { $_ })
  if ($postRows.Count -ne 36) { throw 'Expected exactly 36 successful migration records after local validation.' }
  $postNames = @($postRows | ForEach-Object { $_.Split('|', 2)[0] })
  if ($targetMigration -notin $postNames -or $nextMigration -notin $postNames) { throw 'Migration 35 or 36 success record is missing.' }
  Assert-Checksums $postHistory
  $tableCheck = Invoke-LocalPsql @'
SELECT (c.relrowsecurity AND c.relforcerowsecurity
  AND pg_get_userbyid(c.relowner)='awfishub_dev'
  AND pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','SELECT,INSERT,UPDATE')
  AND NOT pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','DELETE')
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system')
    AND pg_catalog.has_table_privilege(r.oid,'public."EmployeeDocument"'::regclass,'SELECT,INSERT,UPDATE,DELETE'))
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r',c.relowner))) acl
    WHERE acl.grantee=0 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')))::text
FROM pg_catalog.pg_class c WHERE c.oid='public."EmployeeDocument"'::regclass;
'@
  if ($tableCheck -cne 'true') { throw 'EmployeeDocument RLS, ownership or restricted runtime privilege check failed.' }
  $auditCheck = Invoke-LocalPsql @'
SELECT (EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname='EmployeeDocument_require_audit' AND NOT tgisinternal)
 AND EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname='EmployeeDocument_require_audit' AND tgdeferrable AND tginitdeferred)
 AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE proname='awfishub_employee_document_audit_guard' AND prosecdef=false)
 AND NOT has_function_privilege('public','public.awfishub_employee_document_audit_guard()','EXECUTE'))::text;
'@
  if ($auditCheck -cne 'true') { throw 'Transactional mandatory EmployeeDocument audit enforcement is missing.' }
  $uniqueIndex = Invoke-LocalPsql "SELECT count(*) FROM pg_catalog.pg_indexes WHERE schemaname='public' AND tablename='EmployeeDocument' AND indexname='EmployeeDocument_storageObjectKey_key';"
  if ($uniqueIndex -cne '1') { throw 'Employee document storage-object uniqueness is missing.' }
  $admin = Invoke-LocalPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp
JOIN public."Role" r ON r."id"=rp."roleId"
JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
  if ($admin -cne 'departments.catalogue.view:ORG,departments.manage:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'Administrator six-permission policy differs from the approved state.' }
  $policy = Invoke-LocalPsql @'
SELECT (EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='documents.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='documents.manage' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='documents.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='documents.manage' AND rp.scope='ORG')
 AND NOT EXISTS (SELECT 1 FROM public."Permission" p WHERE p.code='documents.view_own')
 AND NOT EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='ADMIN' AND p.code LIKE 'documents.%')
 AND (SELECT count(*) FROM public."AdminRoleDelegationPolicy")=1
 AND EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy"))::text;
'@
  if ($policy -cne 'true') { throw 'HR, Founder, own-document or Administrator document permission policy verification failed.' }

  $env:PGUSER = $expectedRuntime; $env:PGPASSWORD = $runtimePassword
  $runtimeIdentity = Invoke-LocalPsql "SELECT current_database() || '|' || current_user || '|' || pg_catalog.pg_has_role(current_user,'awfishub_app','member')::text;"
  if ($runtimeIdentity -cne 'awfishub_migration_check|awfishub_t_app|true') { throw 'Restricted runtime login or database target check failed.' }
  $runtimeRows = Invoke-LocalPsql 'SELECT count(*) FROM public."EmployeeDocument";'
  Write-Host "PASS: migrations 35 and 36 are applied and verified locally; ADMIN has exactly six approved ORG permissions; restricted runtime can read EmployeeDocument rows (count=$runtimeRows)."
  Write-Host 'Private Supabase Storage is not provisioned by this migration script; configure the private employee-documents bucket separately before upload/access tests.'
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null; $runtimePassword = $null
  $ownerUrl = $null; $runtimeUrl = $null
}
