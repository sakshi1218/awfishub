[CmdletBinding()]
param([switch]$Deploy, [switch]$VerifyOnly)

$ErrorActionPreference = 'Stop'
$projectRef = 'dvhunjdjfvowkbtmmvsf'
$projectHost = 'aws-1-ap-southeast-1.pooler.supabase.com'
$poolerPort = 5432
$ownerUsername = "awfishub_owner.$projectRef"
$backupUsername = "postgres.$projectRef"
$databaseName = 'postgres'
$migrationNames = @(
  '20261221100000_academic_rbac_contract',
  '20261221110000_academic_foundation',
  '20261221120000_academic_sessions_attendance',
  '20261221130000_academic_session_integrity'
)
$academicChecksums = @{
  '20261221100000_academic_rbac_contract' = '8cf2a3c2a05ee3138a84e895f77f7c1b756e5d3069c78453547df9c0bd95568f'
  '20261221110000_academic_foundation' = 'e5aac56c905849ec2b692f12080497af41adc8594df71b784419ebb7d73b9303'
  '20261221120000_academic_sessions_attendance' = '03fc0af8d3a4922a5b2b4b0a8104733eb39e757d472864f361171746d20dc4b6'
  '20261221130000_academic_session_integrity' = 'ab9be4a597f8930b7007f1fb6f012b746bc2a2d3525556f85257d78a9f00a5e6'
}
$migrationDirs = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | ForEach-Object Name | Sort-Object)
if ((Get-Location).Path -cne (Resolve-Path '.').Path -or -not (Test-Path -LiteralPath 'prisma/schema.prisma')) { throw 'Run from the AWfisHub repository root.' }
if ($migrationDirs.Count -ne 40) { throw "Expected exactly 40 migration directories; found $($migrationDirs.Count)." }
foreach ($name in $migrationNames) {
  if ($name -notin $migrationDirs -or -not (Test-Path -LiteralPath "prisma/migrations/$name/migration.sql" -PathType Leaf)) { throw "Missing academic migration: $name" }
  if ((Get-FileHash -LiteralPath "prisma/migrations/$name/migration.sql" -Algorithm SHA256).Hash.ToLowerInvariant() -cne $academicChecksums[$name]) { throw "Pinned academic migration checksum differs: $name" }
}
$expectedApplied = @($migrationDirs | Where-Object { $_ -notin $migrationNames })
if ($Deploy -and $VerifyOnly) { throw 'Choose either -Deploy or -VerifyOnly, not both.' }
if ($VerifyOnly) { $expectedApplied = $migrationDirs }
if (-not $Deploy -and -not $VerifyOnly) {
  Write-Host "Prepared exactly four academic migrations for $projectRef. Source directories are present; no cloud connection was opened."
  Write-Host 'Cloud deployment remains disabled. To deploy, pass -Deploy and complete both project and restore-point confirmations.'
  return
}

if ($Deploy) {
  $confirmation = Read-Host "Type DEPLOY-TRAINER-ACADEMIC-$projectRef to authorize the four pending academic migrations"
  if ($confirmation -cne "DEPLOY-TRAINER-ACADEMIC-$projectRef") { throw 'Project confirmation did not match; no connection was opened.' }
}

$migrationCredential = Get-Credential -UserName $ownerUsername -Message "Migration identity through the approved session pooler for development project $projectRef only"
$backupCredential = Get-Credential -UserName $backupUsername -Message "Backup identity through the approved session pooler for development project $projectRef only"
if ($migrationCredential.UserName -cne $ownerUsername -or $backupCredential.UserName -cne $backupUsername) { throw 'Credential identity did not match the exact approved project identities.' }
$ownerPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($migrationCredential.Password)
try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPtr) } finally { if ($ownerPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPtr) } }
$backupPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPtr) } finally { if ($backupPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr) } }

$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($n in $savedNames) { $saved[$n] = [Environment]::GetEnvironmentVariable($n, 'Process') }
function ConvertTo-PoolerUrl([string]$userName, [string]$password) {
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
function Invoke-TargetSql([string]$sql) {
  $output = $sql | & psql.exe -X -qAt -h $projectHost -p $poolerPort -U $env:PGUSER -d $databaseName -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw "Read-only target SQL validation failed (psql exit $LASTEXITCODE)." }
  return [string]::Join([Environment]::NewLine, [string[]]@($output)).Trim()
}
function Set-Target([string]$userName, [string]$password) {
  $env:PGHOST = $projectHost; $env:PGPORT = [string]$poolerPort; $env:PGDATABASE = $databaseName; $env:PGUSER = $userName; $env:PGPASSWORD = $password; $env:PGSSLMODE = 'require'
}
try {
  Set-Target $ownerUsername $ownerPassword
  $env:DATABASE_URL = ConvertTo-PoolerUrl $ownerUsername $ownerPassword
  $env:DIRECT_URL = $env:DATABASE_URL
  foreach ($variableName in @('DATABASE_URL','DIRECT_URL')) {
    $uri = [Uri]([Environment]::GetEnvironmentVariable($variableName, 'Process'))
    $diagnostic = Get-SafeConnectionDiagnostic $variableName $uri
    $uriUser = [Uri]::UnescapeDataString($uri.UserInfo.Split(':')[0])
    $query = @{}
    foreach ($part in $uri.Query.TrimStart('?').Split('&')) {
      if (-not $part) { continue }
      $pair = $part.Split('=', 2)
      $query[[Uri]::UnescapeDataString($pair[0])] = if ($pair.Count -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
    }
    if ($uri.Scheme -notin @('postgres','postgresql') -or $uriUser -cne $ownerUsername -or
        $uri.Host -cne $projectHost -or $uri.Port -ne $poolerPort -or $uri.AbsolutePath -cne '/postgres' -or
        $query['schema'] -cne 'public' -or $query['sslmode'] -cne 'require') {
      throw "$diagnostic validation failed; expected the approved session pooler, project-scoped owner, database postgres, schema public and TLS."
    }
    Write-Host "$diagnostic validated for project $projectRef."
  }
  if ($env:DATABASE_URL -cne $env:DIRECT_URL) { throw 'DATABASE_URL and DIRECT_URL must use the same approved session-pooler target.' }

  $targetIdentity = Invoke-TargetSql 'SELECT current_database() || ''|'' || current_user || ''|'' || inet_server_port()::text || ''|'' || (SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1) || ''|'' || (SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1);'
  if ($targetIdentity -cne "postgres|awfishub_owner|5432|development|$projectRef") { throw 'Connected database identity or development project marker differs from the approved target.' }

  $history = Invoke-TargetSql @'
SELECT migration_name || '|' || checksum FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
'@
  $rows = @($history -split "`r?`n" | Where-Object { $_ })
  $expectedCount = if ($VerifyOnly) { 40 } else { 36 }
  if ($rows.Count -ne $expectedCount) { throw "Expected $expectedCount applied migrations; found $($rows.Count)." }
  $appliedNames = @($rows | ForEach-Object { $_.Split('|', 2)[0] })
  if (Compare-Object -ReferenceObject $expectedApplied -DifferenceObject $appliedNames) { throw 'Cloud migration names are not exactly the preserved 36-migration baseline with four academic migrations pending.' }
  foreach ($row in $rows) {
    $parts = $row.Split('|', 2)
    $source = "prisma/migrations/$($parts[0])/migration.sql"
    if ($parts.Count -ne 2 -or -not (Test-Path -LiteralPath $source -PathType Leaf) -or (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parts[1].ToLowerInvariant()) { throw "Cloud migration history differs from repository source at $($parts[0])." }
  }
  if ((Invoke-TargetSql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;') -cne '0') { throw 'Unresolved migration records exist.' }
  $preAdmin = Invoke-TargetSql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='ADMIN';
'@
  $expectedAdmin = 'departments.catalogue.view:ORG,departments.manage:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'
  if ($preAdmin -cne $expectedAdmin) { throw 'Administrator six-permission baseline differs.' }
  $preTrainer = Invoke-TargetSql @'
SELECT count(*) FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='TRAINER' AND p."code" LIKE 'academic.%';
'@
  if (-not $VerifyOnly -and $preTrainer -cne '0') { throw 'Academic Trainer permissions already exist before their migrations.' }
  $preEmployee = Invoke-TargetSql @'
SELECT encode(sha256(convert_to(coalesce(string_agg(p."code" || ':' || rp."scope" || ':' || p."isSensitive"::text, E'\n' ORDER BY p."code" COLLATE "C"),''),'UTF8')),'hex')
FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='EMPLOYEE';
'@
  $storedEmployee = Invoke-TargetSql 'SELECT "definitionHash" FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"=''EMPLOYEE'';'
  if ($preEmployee -cne '807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67' -or $storedEmployee -cne $preEmployee) { throw 'Employee permission fingerprint differs from the verified baseline.' }
  $runtimeSecurity = Invoke-TargetSql @'
SELECT (NOT r.rolsuper AND NOT r.rolbypassrls AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles app WHERE app.rolname='awfishub_app' AND NOT app.rolsuper AND NOT app.rolbypassrls) AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid AND m.roleid=pg_catalog.to_regrole('awfishub_app')))::text FROM pg_catalog.pg_roles r WHERE r.rolname='awfishub_runtime';
'@
  if ($runtimeSecurity -cne 'true') { throw 'Runtime role membership or RLS bypass state is not approved.' }

  if (-not $VerifyOnly) {
  Set-Target $backupUsername $backupPassword
  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
  $backupPath = Join-Path $backupRoot ("$projectRef-before-academic-{0}.dump" -f ([Guid]::NewGuid().ToString('N')))
  & (Get-Command pg_dump.exe -ErrorAction Stop).Source --format=custom --schema=public --no-owner --no-acl --host=$projectHost --port=$poolerPort --username=$backupUsername --dbname=$databaseName --file=$backupPath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backupPath -PathType Leaf) -or (Get-Item -LiteralPath $backupPath).Length -le 0) { throw 'Complete public-schema backup failed or is empty.' }
  $archive = & (Get-Command pg_restore.exe -ErrorAction Stop).Source --list $backupPath
  if ($LASTEXITCODE -ne 0 -or -not ($archive | Where-Object { $_ -match 'TABLE DATA\s+public\s+Employee' })) { throw 'Backup archive validation failed or omits Employee data.' }
  $restoreConfirmation = Read-Host "Type RESTORE-POINT-VERIFIED-$projectRef after confirming the backup archive and the project recovery point"
  if ($restoreConfirmation -cne "RESTORE-POINT-VERIFIED-$projectRef") { throw 'Restore-point confirmation did not match; migrations were not started.' }

  Set-Target $ownerUsername $ownerPassword
  $repoRoot = (Get-Location).Path
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path $repoRoot 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
  & (Join-Path $repoRoot 'node_modules/.bin/prisma.cmd') migrate deploy
  if ($LASTEXITCODE -ne 0) { throw "Prisma migrate deploy failed with exit code $LASTEXITCODE." }
  }

  $postHistory = Invoke-TargetSql @'
SELECT migration_name || '|' || checksum FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
'@
  $postRows = @($postHistory -split "`r?`n" | Where-Object { $_ })
  if ($postRows.Count -ne 40) { throw "Expected 40 successful migrations after deployment; found $($postRows.Count)." }
  if ((Invoke-TargetSql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;') -cne '0') { throw 'Unresolved migration records remain after deployment.' }
  foreach ($row in $postRows) {
    $parts = $row.Split('|', 2); $source = "prisma/migrations/$($parts[0])/migration.sql"
    if ($parts.Count -ne 2 -or -not (Test-Path -LiteralPath $source -PathType Leaf) -or (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parts[1].ToLowerInvariant()) { throw "Post-deployment migration checksum differs at $($parts[0])." }
  }
  $trainer = Invoke-TargetSql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='TRAINER';
'@
  $expectedTrainer = 'academic.attendance.record:ASSIGNED_BATCHES,academic.attendance.view:ASSIGNED_BATCHES,academic.batches.view:ASSIGNED_BATCHES,academic.sessions.schedule:ASSIGNED_BATCHES,academic.sessions.view:ASSIGNED_BATCHES,academic.students.view:ASSIGNED_BATCHES'
  if ($trainer -cne $expectedTrainer -or (Invoke-TargetSql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='ADMIN';
'@) -cne $expectedAdmin) { throw 'Trainer or Admin permission contract verification failed.' }
  if ((Invoke-TargetSql 'SELECT "definitionHash" FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"=''EMPLOYEE'';') -cne $preEmployee) { throw 'Employee permission fingerprint changed.' }
  $academicSecurity = Invoke-TargetSql @'
WITH academic_tables AS (
 SELECT c.oid, c.relname, c.relrowsecurity,
        pg_catalog.has_table_privilege('awfishub_app',c.oid,'SELECT,INSERT,UPDATE') AS runtime_grants,
        pg_catalog.has_table_privilege('awfishub_app',c.oid,'DELETE') AS runtime_delete,
        EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl WHERE acl.grantee=0 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')) AS public_grants,
        EXISTS (SELECT 1 FROM pg_catalog.pg_roles api WHERE api.rolname IN ('anon','authenticated','service_role') AND pg_catalog.has_table_privilege(api.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE')) AS api_grants
 FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance')
)
SELECT (count(*)=9 AND bool_and(relrowsecurity AND runtime_grants AND NOT runtime_delete AND NOT public_grants AND NOT api_grants)
 AND bool_and(EXISTS (SELECT 1 FROM pg_catalog.pg_policy pol WHERE pol.polrelid=academic_tables.oid))
 AND (SELECT count(*) FROM pg_catalog.pg_trigger WHERE tgrelid='public."TrainingSession"'::regclass AND tgname='academic_session_integrity_guard' AND NOT tgisinternal)>0)::text FROM academic_tables;
'@
  if ($academicSecurity -cne 'true') { throw 'Academic RLS, runtime grants, public access, or scheduling trigger verification failed.' }
  if ($VerifyOnly) {
    $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
    $backupCandidate = Get-ChildItem -LiteralPath $backupRoot -Filter "$projectRef-before-academic-*.dump" -File -ErrorAction Stop | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $backupCandidate) { throw 'No existing pre-deployment Trainer academic restore archive was found.' }
    $archive = & (Get-Command pg_restore.exe -ErrorAction Stop).Source --list $backupCandidate.FullName
    if ($LASTEXITCODE -ne 0) { throw 'Existing pre-deployment restore archive is unreadable.' }
    # This archive is explicitly named before-academic and was created before migrations 37–40.
    # Validate its original operational baseline; academic tables are verified against live SQL above.
    foreach ($table in @('Employee','Role','Permission','Department','Attendance','LeaveRequest','Task','Notification','Meeting','_prisma_migrations')) {
      if (-not ($archive | Where-Object { $_ -match "TABLE DATA\s+public\s+$table(\s|$)" })) { throw "Pre-deployment restore archive omits baseline $table data." }
    }
    if ($archive | Where-Object { $_ -match 'TABLE DATA\s+public\s+(Course|CourseModule|CourseTopic|TrainingBatch|Student|BatchEnrollment|BatchAssignment|TrainingSession|StudentAttendance)(\s|$)' }) {
      throw 'Archive is labeled pre-deployment but contains post-deployment academic table data; verify archive provenance.'
    }
    Write-Host "PASS: pre-deployment backup archive readable; baseline data verified, academic tables checked against live database: $($backupCandidate.FullName)"
  }
  if ($VerifyOnly) { Write-Host "PASS: read-only verification of all 40 migrations on $projectRef." }
  else { Write-Host "PASS: four academic migrations deployed and verified on $projectRef. Backup archive: $backupPath" }
} finally {
  foreach ($n in $savedNames) { [Environment]::SetEnvironmentVariable($n, $saved[$n], 'Process') }
  $ownerPassword = $null; $backupPassword = $null
}
