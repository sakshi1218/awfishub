[CmdletBinding()]
param([switch]$Deploy)

$ErrorActionPreference = 'Stop'
$projectRef = 'dvhunjdjfvowkbtmmvsf'
$projectHost = "db.$projectRef.supabase.co"
$databaseName = 'postgres'
$targetMigration = '20261218100000_hr_holiday_management'
$targetChecksum = '6727dd9abaDEAC731DAFA9E44C5310712FC658295E632E0C4CADD80815F616EE'.ToLowerInvariant()
$migration33 = '20261217100000_founder_employee_email_correction'
$migration33Checksum = '88f3777ef2c8e84ac5c3a923b7d0a35c2a5f6a7d569d60065bced3177611d73a'
$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerPassword = $null
$backupPassword = $null
$ownerUrl = $null
$directUrl = $null

function ConvertTo-DirectUrl([string]$userName, [string]$password) {
  $userPart = [Uri]::EscapeDataString($userName)
  $passwordPart = [Uri]::EscapeDataString($password)
  return "postgresql://${userPart}:${passwordPart}@$projectHost`:5432/$databaseName`?schema=public&sslmode=require"
}

function Get-SafeConnectionDiagnostic([string]$name, [Uri]$uri) {
  $query = @{}
  foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
    if (-not $part) { continue }
    $pair = $part.Split('=', 2)
    $key = [Uri]::UnescapeDataString($pair[0])
    $value = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
    $query[$key] = $value
  }
  $userName = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
  return "$name target diagnostic: user=$userName host=$($uri.Host) port=$($uri.Port) database=$($uri.AbsolutePath.TrimStart('/')) schema=$($query['schema']) sslmode=$($query['sslmode'])"
}

function Invoke-CloudPsql([string]$sql) {
  $output = $sql | & psql.exe -X -qAt -v ON_ERROR_STOP=1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "Supabase pre/post-deployment SQL check failed (psql exit $code)." }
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

function Get-ExistingSecuritySnapshot {
  return Invoke-CloudPsql @'
SELECT
  (SELECT string_agg(c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('Employee','EmployeeInvitationDelivery','AdminRoleDelegationPolicy','AdminDepartmentPermissionPolicy'))
  || '|' ||
  (SELECT string_agg(p.code || ':' || rp.scope, ',' ORDER BY p.code COLLATE "C")
     FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId"
    WHERE r.code='ADMIN')
  || '|' ||
  (SELECT count(*)::text || ':' || coalesce(string_agg("roleCode" || ':' || "definitionHash", ',' ORDER BY "roleCode"), '')
     FROM public."AdminRoleDelegationPolicy")
  || '|' || (SELECT count(*)::text FROM public."AdminDepartmentPermissionPolicy");
'@
}

try {
  $repoRoot = Get-Location
  if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'prisma/schema.prisma'))) { throw 'Run this script from the AWfisHub repository root.' }
  if (Test-Path -LiteralPath (Join-Path $repoRoot 'prisma.config.ts')) { throw 'Unexpected prisma.config.ts is present; inspect Prisma target resolution first.' }
  $migrationDirectories = @(Get-ChildItem -LiteralPath (Join-Path $repoRoot 'prisma/migrations') -Directory | ForEach-Object { $_.Name } | Sort-Object)
  if ($migrationDirectories.Count -ne 34 -or $targetMigration -notin $migrationDirectories) { throw 'Expected exactly 34 local migration directories including migration 34.' }
  $targetPath = Join-Path $repoRoot "prisma/migrations/$targetMigration/migration.sql"
  if (-not (Test-Path -LiteralPath $targetPath -PathType Leaf)) { throw 'Migration 34 SQL is missing.' }
  $localTargetChecksum = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($localTargetChecksum -cne $targetChecksum) { throw 'Migration 34 checksum differs from the locally verified checksum; refusing deployment.' }
  $migrationSql = Get-Content -LiteralPath $targetPath -Raw
  $hasConditionalRoleRevocations = $migrationSql.Contains("FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'")
  if ($migrationSql -notmatch '(?m)^BEGIN;\s*$' -or $migrationSql -notmatch '(?m)^COMMIT;\s*$' -or
      -not $hasConditionalRoleRevocations) {
    throw 'Migration 34 transaction boundaries or conditional optional-role revocations differ from the locally verified migration.'
  }
  if (-not $Deploy) {
    Write-Host "Prepared migration $targetMigration for Supabase development project $projectRef. No cloud connection or deployment was performed."
    Write-Host 'After explicit deployment approval, run this script with -Deploy and confirm DEPLOY-SUPABASE-HOLIDAY-MIGRATION when prompted.'
    return
  }

  $confirmation = Read-Host "Type DEPLOY-SUPABASE-HOLIDAY-MIGRATION to authorize $targetMigration on development project $projectRef"
  if ($confirmation -cne 'DEPLOY-SUPABASE-HOLIDAY-MIGRATION') { throw 'Cloud deployment confirmation did not match; no connection or mutation was attempted.' }

  $ownerCredential = Get-Credential -UserName 'awfishub_owner' -Message "Supabase development migration owner for $projectRef only"
  if ($ownerCredential.UserName -cne 'awfishub_owner') { throw 'Migration login must be awfishub_owner.' }
  $backupCredential = Get-Credential -UserName 'postgres' -Message "Authorized complete-backup identity for $projectRef only"
  if ($backupCredential.UserName -cne 'postgres') { throw 'Complete backup login must be postgres; no alternate identity will be used.' }
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
  try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }

  $ownerUrl = ConvertTo-DirectUrl 'awfishub_owner' $ownerPassword
  $directUrl = ConvertTo-DirectUrl 'awfishub_owner' $ownerPassword
  $env:DATABASE_URL = $ownerUrl
  $env:DIRECT_URL = $directUrl
  foreach ($variableName in @('DATABASE_URL','DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($variableName, 'Process'))
    $diagnostic = Get-SafeConnectionDiagnostic $variableName $uri
    $query = @{}
    foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
      if (-not $part) { continue }
      $pair = $part.Split('=', 2)
      $key = [Uri]::UnescapeDataString($pair[0])
      $value = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
      $query[$key] = $value
    }
    $uriUser = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    if ($uri.Scheme -notin @('postgres','postgresql') -or $uriUser -cne 'awfishub_owner' -or
        $uri.Host -cne $projectHost -or $uri.Port -ne 5432 -or $uri.AbsolutePath -cne '/postgres' -or
        $query['schema'] -cne 'public' -or $query['sslmode'] -cne 'require') {
      throw "$diagnostic validation failed; expected project $projectRef, database postgres, owner awfishub_owner, port 5432 and TLS."
    }
    Write-Host "$diagnostic validated for development project $projectRef."
  }
  if ($env:DATABASE_URL -cne $env:DIRECT_URL) { throw 'DATABASE_URL and DIRECT_URL must resolve to the same approved owner target.' }

  $env:PGHOST = $projectHost; $env:PGPORT = '5432'; $env:PGDATABASE = $databaseName
  $env:PGUSER = 'awfishub_owner'; $env:PGPASSWORD = $ownerPassword; $env:PGSSLMODE = 'require'
  $identity = Invoke-CloudPsql @'
SELECT current_database() || '|' || current_user || '|' || inet_server_port()::text || '|' ||
       (SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1) || '|' ||
       (SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1);
'@
  if ($identity -cne "postgres|awfishub_owner|5432|development|$projectRef") { throw 'Connected Supabase identity or development marker does not match the approved target.' }

  if ($migrationDirectories.Count -ne 34 -or $migration33 -notin $migrationDirectories) { throw 'Expected the preserved 33-migration baseline plus migration 34.' }
  $local33Checksum = (Get-FileHash -LiteralPath (Join-Path $repoRoot "prisma/migrations/$migration33/migration.sql") -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($local33Checksum -cne $migration33Checksum) { throw 'Migration 33 checksum differs from the previously verified deployment.' }
  $history = Invoke-CloudPsql @'
SELECT migration_name || '|' || checksum
FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
ORDER BY migration_name;
'@
  $migrationRows = @($history -split "`r?`n" | Where-Object { $_ })
  if ($migrationRows.Count -ne 33) { throw "Expected 33 successful migrations before deployment; found $($migrationRows.Count)." }
  $appliedNames = @($migrationRows | ForEach-Object { $_.Split('|', 2)[0] })
  if ($targetMigration -in $appliedNames) { throw 'Migration 34 is already applied; refusing to redeploy.' }
  $pending = @($migrationDirectories | Where-Object { $_ -notin $appliedNames })
  if ($pending.Count -ne 1 -or $pending[0] -cne $targetMigration) { throw "Only migration 34 may be pending; found: $($pending -join ', ')." }
  $unresolved = Invoke-CloudPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved migration records; refusing deployment." }
  Assert-Checksums $history
  $failedMigration34 = Invoke-CloudPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE migration_name='$targetMigration' AND finished_at IS NULL AND rolled_back_at IS NULL;"
  if ($failedMigration34 -cne '0') { throw 'Migration 34 has an unresolved prior record; resolve it using the approved recovery procedure first.' }

  $duplicates = Invoke-CloudPsql 'SELECT count(*) FROM (SELECT lower(btrim("email")) FROM public."Employee" GROUP BY lower(btrim("email")) HAVING count(*) > 1) d;'
  if ($duplicates -cne '0') { throw "Found $duplicates normalized employee email duplicate groups; refusing deployment." }
  $preHoliday = Invoke-CloudPsql @'
SELECT (to_regclass('public."Holiday"') IS NULL
  AND NOT EXISTS (SELECT 1 FROM public."Permission" WHERE "code" IN ('holidays.view','holidays.manage')))::text;
'@
  if ($preHoliday -cne 'true') { throw 'Holiday table or permission already exists before migration 34; refusing deployment.' }

  $adminPermissions = Invoke-CloudPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp
JOIN public."Role" r ON r."id"=rp."roleId"
JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
  if ($adminPermissions -cne 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'ADMIN permission catalogue differs from its approved five-permission baseline.' }
  $delegation = Invoke-CloudPsql @'
SELECT (count(*)=1 AND bool_and("roleCode"='EMPLOYEE'
  AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE')))
  AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy")
FROM public."AdminRoleDelegationPolicy";
'@
  if ($delegation -cne 't') { throw 'ADMIN delegation policy drift detected.' }
  $ownershipRls = Invoke-CloudPsql @'
SELECT bool_and(pg_get_userbyid(c.relowner)='awfishub_owner' AND c.relrowsecurity
  AND c.relforcerowsecurity = (c.relname='EmployeeInvitationDelivery'))
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('Employee','EmployeeInvitationDelivery','AdminRoleDelegationPolicy','AdminDepartmentPermissionPolicy');
'@
  if ($ownershipRls -cne 't') { throw 'Existing public table ownership or RLS state differs from the verified baseline.' }
  $securitySnapshot = Get-ExistingSecuritySnapshot

  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
  $backupPath = Join-Path $backupRoot ("$projectRef-before-$targetMigration-{0}.dump" -f ([Guid]::NewGuid().ToString('N')))
  $env:PGUSER = 'postgres'; $env:PGPASSWORD = $backupPassword
  $pgDump = (Get-Command pg_dump.exe -ErrorAction Stop).Source
  $pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source
  $dumpArgs = @('--format=custom','--schema=public','--no-owner','--no-acl',"--host=$projectHost",'--port=5432','--username=postgres','--dbname=postgres','--file',$backupPath)
  $dumpErrorFile = [IO.Path]::GetTempFileName()
  try { $null = & $pgDump @dumpArgs 2> $dumpErrorFile; $dumpCode = $LASTEXITCODE; $dumpError = Get-Content -LiteralPath $dumpErrorFile -Raw }
  finally { Remove-Item -LiteralPath $dumpErrorFile -Force -ErrorAction SilentlyContinue }
  if ($dumpCode -ne 0) { throw "Authorized postgres pg_dump failed with exit code $dumpCode. $($dumpError.Trim())" }
  if (-not (Test-Path -LiteralPath $backupPath -PathType Leaf) -or (Get-Item -LiteralPath $backupPath).Length -le 0) { throw 'Complete public-schema backup is missing or empty.' }
  $listErrorFile = [IO.Path]::GetTempFileName()
  try { $archiveList = & $pgRestore --list $backupPath 2> $listErrorFile; $listCode = $LASTEXITCODE; $listError = Get-Content -LiteralPath $listErrorFile -Raw }
  finally { Remove-Item -LiteralPath $listErrorFile -Force -ErrorAction SilentlyContinue }
  if ($listCode -ne 0 -or -not ($archiveList | Where-Object { $_ -match 'TABLE DATA\s+public\s+EmployeeInvitationDelivery' })) { throw "Backup archive validation failed or omits EmployeeInvitationDelivery table data (pg_restore exit $listCode). $($listError.Trim())" }

  $env:PGUSER = 'awfishub_owner'; $env:PGPASSWORD = $ownerPassword
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path $repoRoot 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
  & (Join-Path $repoRoot 'node_modules/.bin/prisma.cmd') migrate deploy
  $deployCode = $LASTEXITCODE
  if ($deployCode -ne 0) { throw "Prisma migration deploy failed with exit code $deployCode." }

  $postHistory = Invoke-CloudPsql @'
SELECT migration_name || '|' || checksum
FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
ORDER BY migration_name;
'@
  $postRows = @($postHistory -split "`r?`n" | Where-Object { $_ })
  if ($postRows.Count -ne 34) { throw "Expected 34 successful migration records after deployment; found $($postRows.Count)." }
  if ($targetMigration -notin @($postRows | ForEach-Object { $_.Split('|', 2)[0] })) { throw 'Migration 34 success record is missing.' }
  Assert-Checksums $postHistory
  $postUnresolved = Invoke-CloudPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($postUnresolved -cne '0') { throw "Found $postUnresolved unresolved migrations after deployment." }
  if ((Get-ExistingSecuritySnapshot) -cne $securitySnapshot) { throw 'Existing RBAC, ownership or RLS security snapshot changed during migration.' }

  $holidaySecurity = Invoke-CloudPsql @'
SELECT (c.relowner=pg_catalog.to_regrole('awfishub_owner')::oid AND c.relrowsecurity AND c.relforcerowsecurity
  AND pg_catalog.has_table_privilege('awfishub_app','public."Holiday"','SELECT,INSERT,UPDATE,DELETE')
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
    AND pg_catalog.has_table_privilege(r.oid,'public."Holiday"'::regclass,'SELECT,INSERT,UPDATE,DELETE'))
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c2, LATERAL pg_catalog.aclexplode(coalesce(c2.relacl,pg_catalog.acldefault('r',c2.relowner))) a
    WHERE c2.oid=c.oid AND a.grantee=0 AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')))::text
FROM pg_catalog.pg_class c WHERE c.oid='public."Holiday"'::regclass;
'@
  if ($holidaySecurity -cne 'true') { throw 'Holiday table ownership, RLS, runtime privileges or PUBLIC revocation verification failed.' }
  $optionalTableGrants = Invoke-CloudPsql @'
SELECT count(*) FROM pg_catalog.pg_roles r
WHERE r.rolname IN ('anon','authenticated','service_role')
  AND pg_catalog.has_table_privilege(r.oid,'public."Holiday"'::regclass,'SELECT,INSERT,UPDATE,DELETE');
'@
  if ($optionalTableGrants -cne '0') { throw 'An optional Supabase API role has Holiday table privileges.' }
  $duplicateProtection = Invoke-CloudPsql @'
SELECT (i.indisunique AND pg_catalog.pg_get_indexdef(i.indexrelid) LIKE '%lower%btrim%')::text
FROM pg_catalog.pg_index i
JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
JOIN pg_catalog.pg_namespace n ON n.oid=idx.relnamespace
WHERE n.nspname='public' AND idx.relname='Holiday_date_normalized_name_key' AND i.indrelid='public."Holiday"'::regclass;
'@
  if ($duplicateProtection -cne 'true') { throw 'Holiday normalized date/name unique index verification failed.' }
  $auditGuard = Invoke-CloudPsql @'
SELECT (t.tgdeferrable AND t.tginitdeferred
  AND pg_catalog.pg_get_functiondef(t.tgfoid) LIKE '%HOLIDAY_CREATE%'
  AND pg_catalog.pg_get_functiondef(t.tgfoid) LIKE '%HOLIDAY_UPDATE%'
  AND pg_catalog.pg_get_functiondef(t.tgfoid) LIKE '%HOLIDAY_DELETE%'
  AND pg_catalog.pg_get_functiondef(t.tgfoid) LIKE '%txid_current()%'
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    WHERE p.oid=t.tgfoid AND a.grantee=0 AND a.privilege_type='EXECUTE'))::text
FROM pg_catalog.pg_trigger t
WHERE t.tgrelid='public."Holiday"'::regclass AND t.tgname='Holiday_require_audit' AND t.tgisinternal=false;
'@
  if ($auditGuard -cne 'true') { throw 'Deferred same-transaction Holiday audit enforcement verification failed.' }

  $holidayPermissions = Invoke-CloudPsql @'
SELECT (EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='holidays.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='HR' AND p.code='holidays.manage' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='holidays.view' AND rp.scope='ORG')
 AND EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Role" r ON r.id=rp."roleId" JOIN public."Permission" p ON p.id=rp."permissionId" WHERE r.code='FOUNDER' AND p.code='holidays.manage' AND rp.scope='ORG'))::text;
'@
  if ($holidayPermissions -cne 'true') { throw 'HR or Founder holidays.view/manage ORG permission verification failed.' }
  $postAdminPermissions = Invoke-CloudPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
  if ($postAdminPermissions -cne 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'Administrator permission catalogue changed.' }
  $postDelegation = Invoke-CloudPsql @'
SELECT (count(*)=1 AND bool_and("roleCode"='EMPLOYEE'
  AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE')))
  AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy")
FROM public."AdminRoleDelegationPolicy";
'@
  if ($postDelegation -cne 't') { throw 'Administrator delegation policy changed.' }

  Write-Host "PASS: migration 34 deployed and verified on development project $projectRef. Complete public-schema backup: $backupPath"
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null; $backupPassword = $null; $ownerUrl = $null; $directUrl = $null
}
