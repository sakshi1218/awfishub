$ErrorActionPreference = 'Stop'

$projectRef = 'dvhunjdjfvowkbtmmvsf'
$projectHost = "db.$projectRef.supabase.co"
$databaseName = 'postgres'
$migration33 = '20261217100000_founder_employee_email_correction'
$migration33Checksum = '88f3777ef2c8e84ac5c3a923b7d0a35c2a5f6a7d569d60065bced3177611d73a'
$savedNames = @('DATABASE_URL', 'DIRECT_URL', 'PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'PGSSLMODE', 'PRISMA_SCHEMA_ENGINE_BINARY', 'PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerPassword = $null
$backupPassword = $null
$ownerUrl = $null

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

function Get-PublicSecuritySnapshot {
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
  if (-not (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma/schema.prisma'))) { throw 'Run this script from the AWfisHub repository root.' }
  if (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma.config.ts')) { throw 'Unexpected prisma.config.ts is present; inspect deployment target resolution first.' }

  $ownerCredential = Get-Credential -UserName 'awfishub_owner' -Message "Supabase development migration owner for $projectRef only"
  if ($ownerCredential.UserName -cne 'awfishub_owner') { throw 'Migration login must be awfishub_owner.' }
  $backupCredential = Get-Credential -UserName 'postgres' -Message "Supabase authorized backup identity for $projectRef only"
  if ($backupCredential.UserName -cne 'postgres') { throw 'Complete backup login must be postgres; no alternate identity will be used.' }
  $ownerPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPointer) }
  finally { if ($ownerPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPointer) } }
  $backupPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
  try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPointer) }
  finally { if ($backupPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPointer) } }

  $ownerUrl = ConvertTo-DirectUrl $ownerCredential.UserName $ownerPassword
  $directUrl = ConvertTo-DirectUrl $ownerCredential.UserName $ownerPassword
  $env:DATABASE_URL = $ownerUrl
  $env:DIRECT_URL = $directUrl
  foreach ($name in @('DATABASE_URL', 'DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($name, 'Process'))
    $diagnostic = Get-SafeConnectionDiagnostic $name $uri
    $query = @{}
    foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
      if (-not $part) { continue }
      $pair = $part.Split('=', 2)
      $key = [Uri]::UnescapeDataString($pair[0])
      $value = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
      $query[$key] = $value
    }
    $uriUser = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    if ($uri.Scheme -notin @('postgres', 'postgresql') -or $uriUser -cne 'awfishub_owner' -or
        $uri.Host -cne $projectHost -or $uri.Port -ne 5432 -or $uri.AbsolutePath -cne '/postgres' -or
        $query['schema'] -cne 'public' -or $query['sslmode'] -cne 'require') {
      Write-Error "$diagnostic validation failed. Expected project $projectRef with TLS and schema=public."
      throw "$name does not target the approved Supabase project/database with awfishub_owner and TLS."
    }
    Write-Host "$diagnostic validated for project $projectRef."
  }

  $env:PGHOST = $projectHost
  $env:PGPORT = '5432'
  $env:PGDATABASE = $databaseName
  $env:PGUSER = 'awfishub_owner'
  $env:PGPASSWORD = $ownerPassword
  $env:PGSSLMODE = 'require'
  $identitySql = @'
SELECT current_database() || '|' || current_user || '|' || inet_server_port()::text || '|' ||
       (SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1) || '|' ||
       (SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1);
'@
  $identity = Invoke-CloudPsql $identitySql
  if ($identity -cne "postgres|awfishub_owner|5432|development|$projectRef") { throw 'Connected Supabase identity or development marker does not match the approved target.' }

  $migrationDirectories = @(Get-ChildItem -LiteralPath (Join-Path (Get-Location) 'prisma/migrations') -Directory | ForEach-Object { $_.Name } | Sort-Object)
  if ($migrationDirectories.Count -ne 33 -or $migration33 -notin $migrationDirectories) { throw 'Expected exactly 33 local migration directories including migration 33.' }
  $migrationPath = Join-Path (Get-Location) "prisma/migrations/$migration33/migration.sql"
  $local33Checksum = (Get-FileHash -LiteralPath $migrationPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($local33Checksum -cne $migration33Checksum) { throw 'Migration 33 checksum differs from the locally tested checksum; refusing deployment.' }

  $history = Invoke-CloudPsql "SELECT migration_name || '|' || checksum FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;"
  $migrationRows = @($history -split "`r?`n" | Where-Object { $_ })
  if ($migrationRows.Count -ne 32) { throw "Expected 32 successful migrations before deployment; found $($migrationRows.Count)." }
  $appliedNames = @($migrationRows | ForEach-Object { $_.Split('|', 2)[0] })
  if ($migration33 -in $appliedNames) { throw 'Migration 33 is already successfully applied; refusing deployment.' }
  $pending = @($migrationDirectories | Where-Object { $_ -notin $appliedNames })
  if ($pending.Count -ne 1 -or $pending[0] -cne $migration33) { throw "Only migration 33 may be pending; found: $($pending -join ', ')." }
  $unresolved = Invoke-CloudPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE finished_at IS NULL AND rolled_back_at IS NULL;"
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved migration records; refusing deployment." }
  foreach ($row in $migrationRows) {
    $parts = $row.Split('|', 2)
    $file = Join-Path (Get-Location) "prisma/migrations/$($parts[0])/migration.sql"
    if (-not (Test-Path -LiteralPath $file)) { throw "Applied migration file is missing: $($parts[0])." }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parts[1]) { throw "Applied migration checksum mismatch: $($parts[0])." }
  }
  $duplicates = Invoke-CloudPsql 'SELECT count(*) FROM (SELECT lower(btrim("email")) FROM public."Employee" GROUP BY lower(btrim("email")) HAVING count(*) > 1) d;'
  if ($duplicates -cne '0') { throw "Found $duplicates normalized employee email duplicate groups; refusing deployment." }
  $adminPermissionsSql = @'
SELECT string_agg(p.code || ':' || rp.scope, ',' ORDER BY p.code COLLATE "C")
FROM public."RolePermission" rp
JOIN public."Role" r ON r.id=rp."roleId"
JOIN public."Permission" p ON p.id=rp."permissionId"
WHERE r.code='ADMIN';
'@
  $adminPermissions = Invoke-CloudPsql $adminPermissionsSql
  if ($adminPermissions -cne 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG') { throw 'ADMIN permission catalogue differs from its approved five-permission baseline.' }
  $delegationSql = @'
SELECT (count(*)=1 AND bool_and("roleCode"='EMPLOYEE'))
   AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy")
FROM public."AdminRoleDelegationPolicy";
'@
  $delegation = Invoke-CloudPsql $delegationSql
  if ($delegation -cne 't') { throw 'ADMIN delegation policy drift detected.' }
  $ownershipRls = Invoke-CloudPsql @'
SELECT bool_and(pg_get_userbyid(c.relowner)='awfishub_owner' AND c.relrowsecurity
  AND c.relforcerowsecurity = (c.relname='EmployeeInvitationDelivery'))
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('Employee','EmployeeInvitationDelivery','AdminRoleDelegationPolicy','AdminDepartmentPermissionPolicy');
'@
  if ($ownershipRls -cne 't') { throw 'Public table ownership or expected RLS/forced-RLS state differs from the verified baseline.' }
  $securitySnapshot = Get-PublicSecuritySnapshot

  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
  $backupPath = Join-Path $backupRoot ("$projectRef-before-$migration33-{0}.dump" -f ([Guid]::NewGuid().ToString('N')))
  $env:PGUSER = 'postgres'
  $env:PGPASSWORD = $backupPassword
  $pgDump = (Get-Command pg_dump.exe -ErrorAction Stop).Source
  $pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source
  $dumpArgs = @('--format=custom', '--schema=public', '--no-owner', '--no-acl', "--host=$projectHost", '--port=5432', '--username=postgres', '--dbname=postgres', '--file', $backupPath)
  $dumpErrorFile = [IO.Path]::GetTempFileName()
  try { $null = & $pgDump @dumpArgs 2> $dumpErrorFile; $dumpCode = $LASTEXITCODE; $dumpError = Get-Content -LiteralPath $dumpErrorFile -Raw }
  finally { Remove-Item -LiteralPath $dumpErrorFile -Force -ErrorAction SilentlyContinue }
  if ($dumpCode -ne 0) { throw "Authorized postgres pg_dump failed with exit code $dumpCode. $($dumpError.Trim())" }
  if (-not (Test-Path -LiteralPath $backupPath -PathType Leaf) -or (Get-Item -LiteralPath $backupPath).Length -le 0) { throw 'Backup file is missing or empty.' }
  $listErrorFile = [IO.Path]::GetTempFileName()
  try { $archiveList = & $pgRestore --list $backupPath 2> $listErrorFile; $listCode = $LASTEXITCODE; $listError = Get-Content -LiteralPath $listErrorFile -Raw }
  finally { Remove-Item -LiteralPath $listErrorFile -Force -ErrorAction SilentlyContinue }
  if ($listCode -ne 0 -or -not ($archiveList | Where-Object { $_ -match 'TABLE DATA\s+public\s+EmployeeInvitationDelivery' })) { throw "Backup archive validation failed (pg_restore exit $listCode). $($listError.Trim())" }

  $env:PGUSER = 'awfishub_owner'
  $env:PGPASSWORD = $ownerPassword
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path (Get-Location) 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
  & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate deploy
  $deployCode = $LASTEXITCODE
  if ($deployCode -ne 0) { throw "Prisma migration deploy failed with exit code $deployCode." }

  $postCount = Invoke-CloudPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  $post33 = Invoke-CloudPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE migration_name='$migration33' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  $postUnresolved = Invoke-CloudPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE finished_at IS NULL AND rolled_back_at IS NULL;"
  $postDuplicates = Invoke-CloudPsql 'SELECT count(*) FROM (SELECT lower(btrim("email")) FROM public."Employee" GROUP BY lower(btrim("email")) HAVING count(*) > 1) d;'
  $postIndex = Invoke-CloudPsql "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='Employee' AND indexname='Employee_email_lower_btrim_key';"
  if ($postCount -cne '33' -or $post33 -cne '1' -or $postUnresolved -cne '0' -or $postDuplicates -cne '0' -or $postIndex -cne '1') { throw 'Post-deployment migration, duplicate, unresolved-state or index verification failed.' }
  if ((Get-PublicSecuritySnapshot) -cne $securitySnapshot) { throw 'RBAC, ownership or RLS security snapshot changed during deployment.' }
  $guardSql = @'
SELECT (pg_get_functiondef('public.awfishub_demo_identity_guard()'::regprocedure) LIKE '%awfishub_is_development()%'
        AND EXISTS (SELECT 1 FROM public."DeploymentEnvironment" WHERE "id"=1 AND "environment"='development' AND "projectRef"='dvhunjdjfvowkbtmmvsf')
        AND EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public."Employee"'::regclass AND t.tgname='Employee_demo_identity_guard' AND NOT t.tgisinternal AND t.tgenabled <> 'D')) IS TRUE;
'@
  $guard = Invoke-CloudPsql $guardSql
  if ($guard -cne 't') { throw 'Development-only demo identity guard or development marker verification failed.' }
  $historyAfter = Invoke-CloudPsql "SELECT migration_name || '|' || checksum FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;"
  foreach ($row in @($historyAfter -split "`r?`n" | Where-Object { $_ })) {
    $parts = $row.Split('|', 2)
    $file = Join-Path (Get-Location) "prisma/migrations/$($parts[0])/migration.sql"
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parts[1]) { throw "Post-deployment checksum mismatch: $($parts[0])." }
  }
  Write-Host "Migration 33 deployed and verified on Supabase development project $projectRef. Backup: $backupPath"
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null
  $backupPassword = $null
  $ownerUrl = $null
}
