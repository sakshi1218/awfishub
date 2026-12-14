[CmdletBinding()]
param(
  [switch]$Deploy,
  [switch]$VerifyOnly,
  [switch]$PreflightOnly
)

$ErrorActionPreference = 'Stop'
$projectRef = 'dvhunjdjfvowkbtmmvsf'
$hostName = 'aws-1-ap-southeast-1.pooler.supabase.com'
$port = 5432
$database = 'postgres'
$owner = "awfishub_owner.$projectRef"
$actualOwnerRole = 'awfishub_owner'
$backupUser = "postgres.$projectRef"
$migrationName = '20261222100000_trainer_batch3_academic_outcomes'
$migrationPath = "prisma/migrations/$migrationName/migration.sql"
$pinnedChecksum = '82c6167c4ffd51b28b149426f191cbb5d7fa253b47b95df9ec0ab69fa5259508'
$allMigrations = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | ForEach-Object Name | Sort-Object)
if ((Get-Location).Path -cne (Resolve-Path '.').Path -or -not (Test-Path -LiteralPath 'prisma/schema.prisma')) { throw 'Run from the AWfisHub repository root.' }
if (($Deploy -and $VerifyOnly) -or ($Deploy -and $PreflightOnly) -or ($VerifyOnly -and $PreflightOnly)) { throw 'Choose only one execution mode: -Deploy, -VerifyOnly, or -PreflightOnly.' }
if ($allMigrations.Count -ne 41 -or $allMigrations[-1] -cne $migrationName) { throw "Expected the exact 41-source-migration history ending with $migrationName." }
foreach ($name in $allMigrations) { if (-not (Test-Path -LiteralPath "prisma/migrations/$name/migration.sql" -PathType Leaf)) { throw "Migration source is missing: $name" } }
if (-not (Test-Path -LiteralPath $migrationPath -PathType Leaf)) { throw "Missing migration file: $migrationPath" }
$sourceChecksum = (Get-FileHash -LiteralPath $migrationPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sourceChecksum -cne $pinnedChecksum) { throw 'Batch 3 migration checksum differs from the reviewed source checksum.' }
if (-not $Deploy -and -not $VerifyOnly -and -not $PreflightOnly) {
  Write-Host "Source-only validation passed for project ${projectRef}: 41 migration sources; Batch 3 checksum $sourceChecksum. No cloud connection was opened."
  return
}

if ($VerifyOnly) { $confirmation = Read-Host "Type VERIFY-TRAINER-BATCH3-$projectRef to authorize read-only verification"; if ($confirmation -cne "VERIFY-TRAINER-BATCH3-$projectRef") { throw 'Confirmation did not match; no connection was opened.' } }
if ($PreflightOnly) { Write-Host 'Preflight mode is read-only; no confirmation or database writes are requested.' }
if ($Deploy) {
  $confirmation = Read-Host "Type DEPLOY-TRAINER-BATCH3-$projectRef to authorize deployment from migration 40 to 41"
  if ($confirmation -cne "DEPLOY-TRAINER-BATCH3-$projectRef") { throw 'Deployment confirmation did not match; no connection was opened.' }
  $restoreConfirmation = Read-Host 'Confirm a verified pre-deployment restore point exists by typing RESTORE-POINT-VERIFIED'
  if ($restoreConfirmation -cne 'RESTORE-POINT-VERIFIED') { throw 'Restore-point confirmation did not match; no connection was opened.' }
}

$migrationCredential = Get-Credential -UserName $owner -Message "Approved migration identity for development project $projectRef via its Session Pooler"
if ($migrationCredential.UserName -cne $owner) { throw 'Migration identity did not match the exact approved development project account.' }
$backupCredential = $null
if ($Deploy) {
  $backupCredential = Get-Credential -UserName $backupUser -Message "Approved backup identity for development project $projectRef via its Session Pooler"
  if ($backupCredential.UserName -cne $backupUser) { throw 'Backup identity did not match the exact approved development project account.' }
}
$ownerBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($migrationCredential.Password)
try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerBstr) } finally { if ($ownerBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerBstr) } }
$backupPassword = $null
if ($backupCredential) { $backupBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password); try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupBstr) } finally { if ($backupBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupBstr) } } }

$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}; foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
function ConvertTo-ConnectionUrl([string]$userName, [string]$password) { "postgresql://$([Uri]::EscapeDataString($userName)):$([Uri]::EscapeDataString($password))@$hostName`:$port/$database`?schema=public&sslmode=require" }
function Set-Pooler([string]$userName, [string]$password) { $env:PGHOST=$hostName; $env:PGPORT=[string]$port; $env:PGDATABASE=$database; $env:PGUSER=$userName; $env:PGPASSWORD=$password; $env:PGSSLMODE='require' }
function Invoke-ReadSql([string]$sql) { $output = $sql | & psql.exe -X -qAt -v ON_ERROR_STOP=1; if ($LASTEXITCODE -ne 0) { throw "Read-only verification failed (psql exit $LASTEXITCODE)." }; [string]::Join([Environment]::NewLine, [string[]]@($output)).Trim() }
function Assert-History([int]$expected) {
  $unresolved = [int](Invoke-ReadSql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;')
  if ($unresolved -ne 0) { throw "Found $unresolved unresolved migration record(s)." }
  $history = Invoke-ReadSql 'SELECT migration_name || '':'' || checksum || '':true'' FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;'
  $actual = @($history -split "`r?`n" | Where-Object { $_ })
  if ($actual.Count -ne $expected) { throw "Expected $expected applied migrations; found $($actual.Count)." }
  $actualNames = @($actual | ForEach-Object { $_.Split(':',3)[0] } | Sort-Object)
  $expectedNames = if ($expected -eq 40) { @($allMigrations | Where-Object { $_ -cne $migrationName } | Sort-Object) } else { @($allMigrations) }
  if (@(Compare-Object -ReferenceObject $expectedNames -DifferenceObject $actualNames).Count -ne 0) { throw 'Applied migration names do not match the exact expected pre- or post-deployment history.' }
  foreach ($row in $actual) { $parts=$row.Split(':',3); $name=$parts[0]; if ($parts.Count -ne 3 -or $parts[2] -cne 'true') { throw "Unresolved migration record: $name" }; $file="prisma/migrations/$name/migration.sql"; if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Applied migration source is missing: $name" }; $hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant(); if ($hash -cne $parts[1].ToLowerInvariant()) { throw "Applied migration checksum mismatch: $name" } }
}
function Assert-Batch3State {
  $tableCount = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult');")
  if ($tableCount -ne 12) { throw "Expected all 12 academic tables; found $tableCount." }
  $rls = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult') AND c.relrowsecurity;")
  if ($rls -ne 12) { throw 'RLS is not enabled on every academic table.' }
  $trainer = Invoke-ReadSql "SELECT string_agg(p.""code"" || ':' || rp.""scope"", ',' ORDER BY p.""code"" COLLATE ""C"") FROM public.""RolePermission"" rp JOIN public.""Role"" r ON r.""id""=rp.""roleId"" JOIN public.""Permission"" p ON p.""id""=rp.""permissionId"" WHERE r.""code""='TRAINER' AND p.""code"" LIKE 'academic.%';"
  $trainerCount = @($trainer.Split(',') | Where-Object { $_ }).Count
  $expectedTrainer = 'academic.assessments.manage:ASSIGNED_BATCHES,academic.assessments.view:ASSIGNED_BATCHES,academic.attendance.record:ASSIGNED_BATCHES,academic.attendance.view:ASSIGNED_BATCHES,academic.batches.view:ASSIGNED_BATCHES,academic.progress.update:ASSIGNED_BATCHES,academic.progress.view:ASSIGNED_BATCHES,academic.reports.view:ASSIGNED_BATCHES,academic.results.grade:ASSIGNED_BATCHES,academic.results.release:ASSIGNED_BATCHES,academic.results.view:ASSIGNED_BATCHES,academic.sessions.schedule:ASSIGNED_BATCHES,academic.sessions.view:ASSIGNED_BATCHES,academic.students.view:ASSIGNED_BATCHES'
  if ($trainerCount -ne 14 -or $trainer -cne $expectedTrainer) { throw 'TRAINER academic permission catalogue is not the exact 14-permission assigned-batch contract.' }
  $founder = Invoke-ReadSql "SELECT string_agg(p.""code"" || ':' || rp.""scope"", ',' ORDER BY p.""code"" COLLATE ""C"") FROM public.""RolePermission"" rp JOIN public.""Role"" r ON r.""id""=rp.""roleId"" JOIN public.""Permission"" p ON p.""id""=rp.""permissionId"" WHERE r.""code""='FOUNDER' AND p.""code"" IN ('academic.progress.view','academic.progress.update','academic.assessments.view','academic.assessments.manage','academic.results.view','academic.results.grade','academic.results.release','academic.reports.view');"
  if (@($founder.Split(',') | Where-Object { $_ -match ':ORG$' }).Count -ne 8) { throw 'Founder outcome permissions are incomplete or not organization-scoped.' }
  $founderMatrix = Invoke-ReadSql "SELECT string_agg(p.""code"" || ':' || rp.""scope"", ',' ORDER BY p.""code"" COLLATE ""C"") FROM public.""RolePermission"" rp JOIN public.""Role"" r ON r.""id""=rp.""roleId"" JOIN public.""Permission"" p ON p.""id""=rp.""permissionId"" WHERE r.""code""='FOUNDER' AND p.""code"" LIKE 'academic.%';"
  $expectedFounderMatrix = 'academic.assessments.manage:ORG,academic.assessments.view:ORG,academic.assignments.manage:ORG,academic.attendance.correct:ORG,academic.attendance.view:ORG,academic.batches.manage:ORG,academic.batches.view:ORG,academic.courses.manage:ORG,academic.enrollments.manage:ORG,academic.progress.update:ORG,academic.progress.view:ORG,academic.reports.view:ORG,academic.results.grade:ORG,academic.results.release:ORG,academic.results.view:ORG,academic.sessions.manage:ORG,academic.sessions.view:ORG,academic.students.contacts.view:ORG,academic.students.manage:ORG,academic.students.view:ORG'
  if ($founderMatrix -cne $expectedFounderMatrix) { throw 'Founder academic permission catalogue differs from the approved 20-permission organization matrix.' }
  $admin = Invoke-ReadSql "SELECT string_agg(p.""code"" || ':' || rp.""scope"", ',' ORDER BY p.""code"" COLLATE ""C"") FROM public.""RolePermission"" rp JOIN public.""Role"" r ON r.""id""=rp.""roleId"" JOIN public.""Permission"" p ON p.""id""=rp.""permissionId"" WHERE r.""code""='ADMIN';"
  $expectedAdmin = 'departments.catalogue.view:ORG,departments.manage:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG'
  if ($admin -cne $expectedAdmin) { throw 'ADMIN permission catalogue changed from its protected six-permission matrix.' }
  $employee = Invoke-ReadSql "SELECT encode(sha256(convert_to(coalesce(string_agg(p.""code"" || ':' || rp.""scope"" || ':' || p.""isSensitive""::text,E'\n' ORDER BY p.""code"" COLLATE ""C""),''),'UTF8')),'hex') || ':' || (SELECT ""definitionHash"" FROM public.""AdminRoleDelegationPolicy"" WHERE ""roleCode""='EMPLOYEE') FROM public.""RolePermission"" rp JOIN public.""Role"" r ON r.""id""=rp.""roleId"" JOIN public.""Permission"" p ON p.""id""=rp.""permissionId"" WHERE r.""code""='EMPLOYEE';"
  if ($employee -cne '807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67:807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67') { throw 'Protected EMPLOYEE permission fingerprint changed.' }
  $acl = Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult') AND has_table_privilege('awfishub_app',c.oid,'SELECT') AND has_table_privilege('awfishub_app',c.oid,'INSERT') AND has_table_privilege('awfishub_app',c.oid,'UPDATE') AND NOT has_table_privilege('awfishub_app',c.oid,'DELETE') AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl WHERE acl.grantee=0 OR acl.grantee IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated','service_role')));"
  if ([int]$acl -ne 12) { throw 'Academic runtime privileges or Data API revokes differ from the restricted policy.' }
  $runtime = Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult') AND pg_catalog.to_regrole('awfishub_runtime') IS NOT NULL AND has_table_privilege('awfishub_runtime',c.oid,'SELECT');"
  if ([int]$runtime -ne 12) { throw 'The configured restricted runtime role cannot read all twelve academic tables.' }
  $policies = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename IN ('CourseProgress','Assessment','AssessmentResult') AND policyname='awfishub_app_all' AND 'awfishub_app'=ANY(roles);")
  if ($policies -ne 3) { throw 'Academic outcome RLS policies are missing or target the wrong runtime role.' }
  $allAcademicPolicies = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename IN ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult') AND policyname='awfishub_app_all' AND 'awfishub_app'=ANY(roles);")
  if ($allAcademicPolicies -ne 12) { throw 'Expected the approved awfishub_app RLS policy on all twelve academic tables.' }
  $guards = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_trigger WHERE NOT tgisinternal AND tgname IN ('CourseProgress_integrity_guard','Assessment_integrity_guard','AssessmentResult_integrity_guard');")
  if ($guards -ne 3) { throw 'Academic outcome integrity triggers are missing.' }
  $existingGuards = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_trigger WHERE NOT tgisinternal AND tgname IN ('academic_session_integrity_guard','academic_session_topic_guard','academic_attendance_batch_guard');")
  if ($existingGuards -ne 3) { throw 'Existing academic session or attendance integrity triggers are missing.' }
  $constraints = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_constraint WHERE connamespace='public'::regnamespace AND conname IN ('CourseProgress_enrollment_topic_key','CourseProgress_status_percent_check','Assessment_title_check','AssessmentResult_assessment_enrollment_key','AssessmentResult_marks_nonnegative_check','AssessmentResult_grade_state_check','AssessmentResult_release_check','AssessmentResult_correction_check');")
  if ($constraints -ne 8) { throw 'Academic outcome constraints are missing.' }
  $uniqueConstraints = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_constraint WHERE connamespace='public'::regnamespace AND contype='u' AND conname IN ('CourseProgress_enrollment_topic_key','AssessmentResult_assessment_enrollment_key');")
  if ($uniqueConstraints -ne 2) { throw 'Academic progress/result uniqueness constraints are missing.' }
  $indexes = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_indexes WHERE schemaname='public' AND indexname IN ('CourseProgress_enrollment_status_idx','CourseProgress_topic_status_idx','Assessment_batch_status_date_idx','AssessmentResult_assessment_status_idx','AssessmentResult_enrollment_graded_idx');")
  if ($indexes -ne 5) { throw 'Academic outcome indexes are missing.' }
  $uniqueIndexes = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid=i.indexrelid JOIN pg_catalog.pg_namespace n ON n.oid=x.relnamespace WHERE n.nspname='public' AND i.indisunique AND x.relname IN ('CourseProgress_enrollment_topic_key','AssessmentResult_assessment_enrollment_key');")
  if ($uniqueIndexes -ne 2) { throw 'Academic uniqueness constraints are missing their expected unique indexes.' }
}

try {
  Set-Pooler $owner $ownerPassword
  $env:DATABASE_URL = ConvertTo-ConnectionUrl $owner $ownerPassword; $env:DIRECT_URL = $env:DATABASE_URL
  $identitySql = @'
SELECT current_database() || '|' || current_user || '|' || inet_server_port()::text || '|' ||
       coalesce((SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1),'MISSING') || '|' ||
       coalesce((SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1),'MISSING') || '|' ||
       has_schema_privilege(current_user,'public','CREATE')::text;
'@
  $identity = Invoke-ReadSql $identitySql
  $identityParts = $identity.Split('|')
  $identityLabels = @('database','postgres role','server port','environment','project reference','public schema CREATE')
  $identityExpected = @('postgres',$actualOwnerRole,'5432','development',$projectRef,'true')
  $identityFailed = $false
  for ($i=0; $i -lt $identityExpected.Count; $i++) {
    $actual = if ($i -lt $identityParts.Count) { $identityParts[$i] } else { 'MISSING' }
    $passed = $actual -ceq $identityExpected[$i]
    $diagnosticStatus = 'FAIL'
    if ($passed) { $diagnosticStatus = 'PASS' }
    Write-Host ("{0}: {1} (expected {2}) actual={3}" -f $diagnosticStatus,$identityLabels[$i],$identityExpected[$i],$actual)
    if (-not $passed) { $identityFailed = $true }
  }
  if ($identityFailed) { throw 'One or more sanitized target identity assertions failed; no deployment action was started.' }
  if ($PreflightOnly) {
    Assert-History 40
    $rolledBack = [int](Invoke-ReadSql 'SELECT count(*) FROM public."_prisma_migrations" WHERE rolled_back_at IS NOT NULL;')
    $outcomeTableCount = [int](Invoke-ReadSql "SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ('CourseProgress','Assessment','AssessmentResult');")
    if ($outcomeTableCount -ne 0) { throw 'Preflight expected all three Batch 3 outcome tables to be absent.' }
    $preTrainer = Invoke-ReadSql @'
SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C")
FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='TRAINER' AND p."code" LIKE 'academic.%';
'@
    $preTrainerExpected = 'academic.attendance.record:ASSIGNED_BATCHES,academic.attendance.view:ASSIGNED_BATCHES,academic.batches.view:ASSIGNED_BATCHES,academic.sessions.schedule:ASSIGNED_BATCHES,academic.sessions.view:ASSIGNED_BATCHES,academic.students.view:ASSIGNED_BATCHES'
    if ($preTrainer -cne $preTrainerExpected) { throw 'Preflight Trainer permission catalogue differs from its exact six-permission baseline.' }
    Write-Host "PASS: forty source checksums verified; rolled-back historical rows: $rolledBack; unresolved rows: 0."
    Write-Host 'PASS: Batch 3 tables absent; Trainer has the exact existing six academic permissions. Read-only preflight complete.'
    return
  }
  if ($Deploy) {
    Assert-History 40
    $archiveDir = Join-Path $env:LOCALAPPDATA 'AWfisHub\trainer-batch3-backups'
    New-Item -ItemType Directory -Path $archiveDir -Force | Out-Null
    $archive = Join-Path $archiveDir ("trainer-academic-pre-41-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Set-Pooler $backupUser $backupPassword
    & pg_dump.exe -Fc --no-owner --no-acl --file=$archive --host=$hostName --port=$port --username=$backupUser --dbname=$database
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $archive -PathType Leaf) -or (Get-Item -LiteralPath $archive).Length -le 0) { throw 'Pre-deployment backup failed.' }
    $archiveListing = & pg_restore.exe --list $archive 2>$null
    if ($LASTEXITCODE -ne 0 -or -not ($archiveListing -match 'TABLE public _prisma_migrations') -or -not ($archiveListing -match 'TABLE public TrainingSession') -or $archiveListing -match 'TABLE public (CourseProgress|Assessment|AssessmentResult)') { throw 'Pre-deployment archive is unreadable or does not match the migration-40 schema.' }
    Set-Pooler $owner $ownerPassword
    $env:DATABASE_URL = ConvertTo-ConnectionUrl $owner $ownerPassword; $env:DIRECT_URL = $env:DATABASE_URL
    $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path (Get-Location) 'node_modules/@prisma/engines/schema-engine-windows.exe'
    $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
    & npx.cmd prisma migrate deploy
    if ($LASTEXITCODE -ne 0) { throw 'Prisma migration deployment failed.' }
    Assert-History 41
    Assert-Batch3State
    Write-Host "Migration $migrationName deployed and verified. Backup archive: $archive"
  } else {
    Assert-History 41
    Assert-Batch3State
    $archiveRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\trainer-batch3-backups'
    $archive = Get-ChildItem -LiteralPath $archiveRoot -Filter 'trainer-academic-pre-41-*.dump' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $archive) { throw 'No preserved pre-deployment archive was found for verification.' }
    $archiveListing = & pg_restore.exe --list $archive.FullName 2>$null
    if ($LASTEXITCODE -ne 0 -or -not ($archiveListing -match 'TABLE public _prisma_migrations') -or -not ($archiveListing -match 'TABLE public TrainingSession') -or $archiveListing -match 'TABLE public CourseProgress') { throw 'Pre-deployment backup archive failed baseline-schema provenance/content checks.' }
    Write-Host "Read-only verification passed for migration 41 and the preserved pre-deployment archive $($archive.Name)."
  }
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null; $backupPassword = $null; $migrationCredential = $null; $backupCredential = $null
}
