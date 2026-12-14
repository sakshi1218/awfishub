[CmdletBinding()]
param([switch]$Deploy)

# Guarded two-migration deployment based on deploy-holiday-management.ps1 (migration 34).
# Default mode validates the local migration files only. Cloud access requires -Deploy and
# a typed confirmation; migration 35 (documents) always runs before migration 36 (ADMIN).
$ErrorActionPreference = 'Stop'
$projectRef = 'dvhunjdjfvowkbtmmvsf'
$projectHost = 'aws-1-ap-southeast-1.pooler.supabase.com'
$poolerPort = 5432
$ownerUsername = "awfishub_owner.$projectRef"
$backupUsername = "postgres.$projectRef"
$databaseName = 'postgres'
$migration34 = '20261218100000_hr_holiday_management'
$migration34Checksum = '6727dd9abadeac731dafa9e44c5310712fc658295e632e0c4cadd80815f616ee'
$migration35 = '20261219100000_hr_employee_documents'
$migration35Checksum = '54f45dd91420cc56f5e85c89645741246529e9d07b1e9a335e75388a94b00365'
$migration36 = '20261220100000_admin_department_management_permission'
$migration36Checksum = 'a20e4e04be213eb5108aa78d38f05e91ff0869860ba1a80187ee27cbdbbff12b'
$expectedAdminBefore = 'departments.catalogue.view:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'
$expectedAdminAfter = 'departments.catalogue.view:ORG,departments.manage:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'
$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerPassword = $null
$backupPassword = $null

function ConvertTo-DirectUrl([string]$userName, [string]$password) {
  return "postgresql://$([Uri]::EscapeDataString($userName)):$([Uri]::EscapeDataString($password))@$projectHost`:$poolerPort/$databaseName`?schema=public&sslmode=require"
}

function Get-SafeConnectionDiagnostic([string]$name, [Uri]$uri) {
  $query = @{}
  foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
    if (-not $part) { continue }
    $pair = $part.Split('=', 2)
    $query[[Uri]::UnescapeDataString($pair[0])] = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
  }
  $userName = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
  return "$name target diagnostic: user=$userName host=$($uri.Host) port=$($uri.Port) database=$($uri.AbsolutePath.TrimStart('/')) schema=$($query['schema']) sslmode=$($query['sslmode'])"
}

function Invoke-CloudPsql([string]$sql) {
  $output = $sql | & psql.exe -X -qAt -h $projectHost -p $poolerPort -U $env:PGUSER -d $databaseName -v ON_ERROR_STOP=1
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
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parts[1].ToLowerInvariant()) {
      throw "Applied migration checksum differs: $($parts[0])."
    }
  }
}

function Get-AdminPermissions {
  return Invoke-CloudPsql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp
JOIN public."Role" r ON r."id"=rp."roleId"
JOIN public."Permission" p ON p."id"=rp."permissionId"
WHERE r."code"='ADMIN';
'@
}

function Verify-PostDeployment([string]$expectedFingerprint) {
  $postHistory = Invoke-CloudPsql @'
SELECT migration_name || '|' || checksum FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
'@
  $postRows = @($postHistory -split "`r?`n" | Where-Object { $_ })
  if ($postRows.Count -ne 36) { throw "Expected 36 successful migrations after deployment; found $($postRows.Count)." }
  $postNames = @($postRows | ForEach-Object { $_.Split('|',2)[0] })
  if ($migration35 -notin $postNames -or $migration36 -notin $postNames) { throw 'Migration 35 or 36 success record is missing.' }
  Assert-Checksums $postHistory
  if ((Invoke-CloudPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;') -cne '0') { throw 'Unresolved migration records remain after deployment.' }
  if ((Get-AdminPermissions) -cne $expectedAdminAfter) { throw 'Post-deployment ADMIN permission set is not exactly the approved six ORG permissions.' }
  if ((Invoke-CloudPsql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');") -cne $expectedFingerprint) { throw 'EMPLOYEE delegation fingerprint changed during deployment.' }
  $postPolicy = Invoke-CloudPsql @'
SELECT (count(*)=1 AND bool_and("roleCode"='EMPLOYEE'
 AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy"))
FROM public."AdminRoleDelegationPolicy";
'@
  if ($postPolicy -cne 't') { throw 'Post-deployment ADMIN delegation restrictions changed.' }
  $documentSecurity = Invoke-CloudPsql @'
SELECT (c.relrowsecurity AND c.relforcerowsecurity AND pg_get_userbyid(c.relowner)='awfishub_owner'
 AND pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','SELECT,INSERT,UPDATE')
 AND NOT pg_catalog.has_table_privilege('awfishub_app','public."EmployeeDocument"','DELETE')
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
   AND pg_catalog.has_table_privilege(r.oid,'public."EmployeeDocument"'::regclass,'SELECT,INSERT,UPDATE,DELETE'))
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
   WHERE acl.grantee=0 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')))::text
FROM pg_catalog.pg_class c WHERE c.oid='public."EmployeeDocument"'::regclass;
'@
  if ($documentSecurity -cne 'true') { throw 'EmployeeDocument ownership, RLS, PUBLIC ACL or runtime privilege verification failed.' }
}

try {
  $repoRoot = Get-Location
  if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'prisma/schema.prisma'))) { throw 'Run from the AWfisHub repository root.' }
  if (Test-Path -LiteralPath (Join-Path $repoRoot 'prisma.config.ts')) { throw 'Unexpected prisma.config.ts is present; inspect Prisma target resolution first.' }
  $migrationDirectories = @(Get-ChildItem -LiteralPath (Join-Path $repoRoot 'prisma/migrations') -Directory | ForEach-Object Name | Sort-Object)
  if ($migrationDirectories.Count -ne 36 -or $migrationDirectories[-2] -cne $migration35 -or $migrationDirectories[-1] -cne $migration36) {
    throw 'Expected migrations 1–36 with Employee Documents (35) followed by Administrator Department Management (36).'
  }
  $pinnedMigrations = @(
    [pscustomobject]@{ Name = $migration34; Checksum = $migration34Checksum },
    [pscustomobject]@{ Name = $migration35; Checksum = $migration35Checksum },
    [pscustomobject]@{ Name = $migration36; Checksum = $migration36Checksum }
  )
  foreach ($migration in $pinnedMigrations) {
    $file = Join-Path $repoRoot "prisma/migrations/$($migration.Name)/migration.sql"
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Migration source is missing: $($migration.Name)." }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $migration.Checksum) { throw "Pinned migration checksum differs: $($migration.Name)." }
  }
  $sql35 = Get-Content -LiteralPath (Join-Path $repoRoot "prisma/migrations/$migration35/migration.sql") -Raw
  $sql36 = Get-Content -LiteralPath (Join-Path $repoRoot "prisma/migrations/$migration36/migration.sql") -Raw
  if ($sql35 -notmatch '(?m)^BEGIN;\s*$' -or $sql35 -notmatch '(?m)^COMMIT;\s*$' -or
      $sql36 -notmatch '(?m)^BEGIN;\s*$' -or $sql36 -notmatch '(?m)^COMMIT;\s*$' -or
      $sql36 -notmatch 'expected the approved five-permission baseline' -or
      $sql36 -notmatch 'expected exactly six approved ORG permissions') {
    throw 'Migration 35/36 transaction boundaries or ADMIN pre/postconditions differ from the locally verified SQL.'
  }
  if (-not $Deploy) {
    Write-Host "Local preflight passed for migrations 35 and 36. Pinned checksums: 35=$migration35Checksum 36=$migration36Checksum. No cloud connection was made."
    Write-Host 'After explicit cloud deployment approval, run with -Deploy and type DEPLOY-SUPABASE-HR-MIGRATIONS-35-36 when prompted.'
    return
  }

  $confirmation = Read-Host "Type DEPLOY-SUPABASE-HR-MIGRATIONS-35-36 to authorize deployment if pending, or read-only verification if already applied, on development project $projectRef"
  if ($confirmation -cne 'DEPLOY-SUPABASE-HR-MIGRATIONS-35-36') { throw 'Cloud confirmation did not match; no connection or mutation was attempted.' }
  $ownerCredential = Get-Credential -UserName $ownerUsername -Message "Supabase development migration owner through the approved session pooler for $projectRef only"
  if ($ownerCredential.UserName -cne $ownerUsername) { throw "Migration login must be $ownerUsername." }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) } }

  $env:DATABASE_URL = ConvertTo-DirectUrl $ownerUsername $ownerPassword
  $env:DIRECT_URL = $env:DATABASE_URL
  foreach ($variableName in @('DATABASE_URL','DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($variableName, 'Process'))
    $diagnostic = Get-SafeConnectionDiagnostic $variableName $uri
    $query = @{}
    foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
      if (-not $part) { continue }
      $pair = $part.Split('=', 2)
      $query[[Uri]::UnescapeDataString($pair[0])] = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
    }
    $uriUser = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    if ($uri.Scheme -notin @('postgres','postgresql') -or $uriUser -cne $ownerUsername -or
        $uri.Host -cne $projectHost -or $uri.Port -ne $poolerPort -or $uri.AbsolutePath -cne '/postgres' -or
        $query['schema'] -cne 'public' -or $query['sslmode'] -cne 'require') {
      throw "$diagnostic validation failed; expected session pooler $projectHost port $poolerPort, owner $ownerUsername, database postgres, schema public and TLS."
    }
    Write-Host "$diagnostic validated for Supabase project $projectRef."
  }
  if ($env:DATABASE_URL -cne $env:DIRECT_URL) { throw 'DATABASE_URL and DIRECT_URL must use the same approved session-pooler target.' }

  $env:PGHOST = $projectHost; $env:PGPORT = [string]$poolerPort; $env:PGDATABASE = $databaseName
  $env:PGUSER = $ownerUsername; $env:PGPASSWORD = $ownerPassword; $env:PGSSLMODE = 'require'
  $identity = Invoke-CloudPsql @'
SELECT current_database() || '|' || current_user || '|' || inet_server_port()::text || '|' ||
       (SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1) || '|' ||
       (SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1);
'@
  if ($identity -cne "postgres|awfishub_owner|5432|development|$projectRef") { throw 'Connected target is not the approved development project and migration owner.' }

  $history = Invoke-CloudPsql @'
SELECT migration_name || '|' || checksum FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
'@
  $rows = @($history -split "`r?`n" | Where-Object { $_ })
  $appliedNames = @($rows | ForEach-Object { $_.Split('|',2)[0] })
  Assert-Checksums $history
  $unresolved = Invoke-CloudPsql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;'
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved migrations; refusing deployment or verification." }
  if ($rows.Count -eq 36) {
    if ($migration35 -notin $appliedNames -or $migration36 -notin $appliedNames) { throw '36 successful records do not include both migrations 35 and 36.' }
    $fingerprint = Invoke-CloudPsql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');"
    if ($fingerprint -cnotmatch '^[0-9a-f]{64}$') { throw 'EMPLOYEE delegation fingerprint is missing or malformed.' }
    Verify-PostDeployment $fingerprint
    Write-Host "PASS: all 36 migrations were already applied on $projectRef; read-only verification passed. No backup or migration deployment was repeated."
    return
  }
  if ($rows.Count -ne 34) { throw "Expected either 34 successful migrations before deployment or 36 for verification; found $($rows.Count)." }
  $pending = @($migrationDirectories | Where-Object { $_ -notin $appliedNames })
  if ($pending.Count -ne 2 -or $pending[0] -cne $migration35 -or $pending[1] -cne $migration36) { throw "Pending migrations are not exactly 35 then 36: $($pending -join ', ')." }
  if ((Get-AdminPermissions) -cne $expectedAdminBefore) { throw 'ADMIN is not at the approved five-permission baseline.' }
  $fingerprint = Invoke-CloudPsql "SELECT public.awfishub_admin_role_permission_hash('EMPLOYEE');"
  if ($fingerprint -cnotmatch '^[0-9a-f]{64}$') { throw 'EMPLOYEE delegation fingerprint is missing or malformed.' }
  $delegation = Invoke-CloudPsql @'
SELECT (count(*)=1 AND bool_and("roleCode"='EMPLOYEE'
 AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
 AND NOT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy"))
FROM public."AdminRoleDelegationPolicy";
'@
  if ($delegation -cne 't') { throw 'EMPLOYEE-only delegation policy or department-delegation restriction differs from baseline.' }

  $backupCredential = Get-Credential -UserName $backupUsername -Message "Authorized complete-backup identity through the approved session pooler for $projectRef only"
  if ($backupCredential.UserName -cne $backupUsername) { throw "Complete backup login must be $backupUsername." }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
  try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) } }

  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
  $backupPath = Join-Path $backupRoot ("$projectRef-before-$migration35-$migration36-{0}.dump" -f ([Guid]::NewGuid().ToString('N')))
  $env:PGHOST = $projectHost; $env:PGPORT = [string]$poolerPort; $env:PGDATABASE = $databaseName
  $env:PGUSER = $backupUsername; $env:PGPASSWORD = $backupPassword; $env:PGSSLMODE = 'require'
  $pgDump = (Get-Command pg_dump.exe -ErrorAction Stop).Source
  $pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source
  $dumpArgs = @('--format=custom','--schema=public','--no-owner','--no-acl',"--host=$projectHost","--port=$poolerPort","--username=$backupUsername","--dbname=$databaseName",'--file',$backupPath)
  & $pgDump @dumpArgs
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backupPath -PathType Leaf) -or (Get-Item -LiteralPath $backupPath).Length -le 0) { throw 'Complete public-schema backup failed or is empty.' }
  $archiveList = & $pgRestore --list $backupPath
  if ($LASTEXITCODE -ne 0 -or -not ($archiveList | Where-Object { $_ -match 'TABLE DATA\s+public\s+Employee' })) { throw 'Backup validation failed or omitted Employee table data.' }

  $env:PGHOST = $projectHost; $env:PGPORT = [string]$poolerPort; $env:PGDATABASE = $databaseName
  $env:PGUSER = $ownerUsername; $env:PGPASSWORD = $ownerPassword; $env:PGSSLMODE = 'require'
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path $repoRoot 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
  & (Join-Path $repoRoot 'node_modules/.bin/prisma.cmd') migrate deploy
  if ($LASTEXITCODE -ne 0) { throw "Prisma migration deploy failed with exit code $LASTEXITCODE." }

  Verify-PostDeployment $fingerprint

  Write-Host "PASS: migrations 35 and 36 deployed and verified on $projectRef. ADMIN permissions=$expectedAdminAfter. Backup=$backupPath"
  Write-Host 'Document storage was not configured or tested.'
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null; $backupPassword = $null
}
