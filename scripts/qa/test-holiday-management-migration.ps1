[CmdletBinding()]
param([switch]$ApplyLocal)

$ErrorActionPreference = 'Stop'
$expectedHost = 'localhost'
$expectedPort = 5432
$expectedDatabase = 'awfishub_migration_check'
$expectedOwner = 'awfishub_dev'
$expectedRuntime = 'awfishub_t_app'
$targetMigration = '20261218100000_hr_holiday_management'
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
  if ($dirs.Count -ne 34 -or $targetMigration -notin $dirs) { throw 'Expected exactly 34 migration directories including migration 34.' }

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
  if ($rows.Count -notin @(33,34)) { throw "Expected migration baseline 33 or 34; found $($rows.Count)." }
  Assert-Checksums $history
  $unresolved = Invoke-LocalPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved migration records." }
  $appliedNames = @($rows | ForEach-Object { $_.Split('|', 2)[0] })
  if ($rows.Count -eq 33) {
    $pending = @($dirs | Where-Object { $_ -notin $appliedNames })
    if ($pending.Count -ne 1 -or $pending[0] -cne $targetMigration) { throw 'Only migration 34 may be pending.' }
    if (-not $ApplyLocal) { throw 'Migration 34 is prepared but not applied. Re-run with -ApplyLocal to authorize applying it to the verified localhost database.' }
    $confirmation = Read-Host 'Type APPLY-LOCAL-HOLIDAY-MIGRATION to apply migration 34 only'
    if ($confirmation -cne 'APPLY-LOCAL-HOLIDAY-MIGRATION') { throw 'Local migration confirmation did not match; nothing was applied.' }
    & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate deploy
    if ($LASTEXITCODE -ne 0) { throw "Prisma migration deploy failed with exit code $LASTEXITCODE." }
  } elseif ($targetMigration -notin $appliedNames) { throw 'Migration 34 count exists but target migration is absent.' }

  $postHistory = Invoke-LocalPsql 'SELECT migration_name || ''|'' || checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  $postRows = @($postHistory -split "`r?`n" | Where-Object { $_ })
  if ($postRows.Count -ne 34 -or $targetMigration -notin @($postRows | ForEach-Object { $_.Split('|', 2)[0] })) { throw 'Expected migration 34 and 34 successful migration records.' }
  Assert-Checksums $postHistory
  $tableCheck = Invoke-LocalPsql @'
SELECT (c.relrowsecurity AND c.relforcerowsecurity
  AND pg_get_userbyid(c.relowner)='awfishub_dev'
  AND pg_catalog.has_table_privilege('awfishub_app','public."Holiday"','SELECT,INSERT,UPDATE,DELETE')
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
    AND pg_catalog.has_table_privilege(r.oid,'public."Holiday"'::regclass,'SELECT,INSERT,UPDATE,DELETE')))::text
FROM pg_catalog.pg_class c WHERE c.oid='public."Holiday"'::regclass;
'@
  if ($tableCheck -cne 'true') { throw 'Holiday RLS, ownership or restricted runtime privilege check failed.' }
  $uniqueIndex = Invoke-LocalPsql "SELECT count(*) FROM pg_catalog.pg_indexes WHERE schemaname='public' AND tablename='Holiday' AND indexname='Holiday_date_normalized_name_key';"
  if ($uniqueIndex -cne '1') { throw 'Holiday date/name duplicate protection index is missing.' }
  $admin = Invoke-LocalPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp
JOIN public."Role" r ON r."id"=rp."roleId"
JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
  if ($admin -cne 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'Administrator five-permission policy changed.' }
  $policy = Invoke-LocalPsql @'
SELECT (EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='holidays.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='holidays.manage' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='holidays.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='holidays.manage' AND rp.scope='ORG'))::text;
'@
  if ($policy -cne 'true') { throw 'HR or Founder holiday ORG permissions are missing.' }

  $env:PGUSER = $expectedRuntime; $env:PGPASSWORD = $runtimePassword
  $runtimeIdentity = Invoke-LocalPsql "SELECT current_database() || '|' || current_user || '|' || pg_catalog.pg_has_role(current_user,'awfishub_app','member')::text;"
  if ($runtimeIdentity -cne 'awfishub_migration_check|awfishub_t_app|true') { throw 'Restricted runtime login or database target check failed.' }
  $runtimeRows = Invoke-LocalPsql 'SELECT count(*) FROM public."Holiday";'
  Write-Host "PASS: migration 34 is applied and verified locally; restricted runtime can read Holiday rows (count=$runtimeRows)."
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null; $runtimePassword = $null
  $ownerUrl = $null; $runtimeUrl = $null
}
