[CmdletBinding()]
param(
  [switch]$PreflightOnly,
  [switch]$ApplyAndTest,
  [switch]$IntegrationOnly,
  [switch]$Auto,
  [switch]$Batch2ApplyAndTest,
  [switch]$Batch2IntegrationOnly,
  [switch]$Batch2RecoverAndTest,
  [switch]$AnalyticsIntegrationOnly
)

$ErrorActionPreference = 'Stop'
$dbName = 'awfishub_trainer_batch3_validation_v2'
$ownerName = 'awfishub_dev'
$runtimeName = 'awfishub_t_app'
$batch1MigrationName = '20261223100000_counselor_batch1_inquiries'
$migrationName = '20261223110000_counselor_actor_helper_execute'
$batch2MigrationName = '20261224100000_counselor_batch2_operations'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -cne $root) { throw 'Run from the AWfisHub repository root.' }
Import-Module -Name (Join-Path $PSScriptRoot 'counselor-verification-output.psm1') -Force
$modeCount = 0; if ($PreflightOnly) { $modeCount++ }; if ($ApplyAndTest) { $modeCount++ }; if ($IntegrationOnly) { $modeCount++ }; if ($Auto) { $modeCount++ }; if ($Batch2ApplyAndTest) { $modeCount++ }; if ($Batch2IntegrationOnly) { $modeCount++ }; if ($Batch2RecoverAndTest) { $modeCount++ }; if ($AnalyticsIntegrationOnly) { $modeCount++ }
if ($modeCount -gt 1) { throw 'Choose exactly one runner mode.' }
if ($modeCount -eq 0) { $Auto = $true }
$mode = if ($PreflightOnly) { 'PreflightOnly' } elseif ($ApplyAndTest) { 'ApplyAndTest' } elseif ($IntegrationOnly) { 'IntegrationOnly' } elseif ($Batch2ApplyAndTest) { 'Batch2ApplyAndTest' } elseif ($Batch2IntegrationOnly) { 'Batch2IntegrationOnly' } elseif ($Batch2RecoverAndTest) { 'Batch2RecoverAndTest' } elseif ($AnalyticsIntegrationOnly) { 'AnalyticsIntegrationOnly' } else { 'Auto' }

$migrationDirs = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | Where-Object { $_.Name -match '^\d{14}_.+' } | Sort-Object Name)
if ($migrationDirs.Count -ne 44 -or $migrationDirs[-1].Name -cne $batch2MigrationName -or $migrationDirs[-2].Name -cne $migrationName -or $migrationDirs[-3].Name -cne $batch1MigrationName) { throw 'Expected 44 source migrations including the forward-only Counselor Batch 2 migration.' }
$migrationFile = Join-Path $migrationDirs[-1].FullName 'migration.sql'
if (-not (Test-Path -LiteralPath $migrationFile -PathType Leaf)) { throw 'Counselor migration source is missing.' }
$prismaVersion = (Get-Content -Raw 'node_modules/@prisma/client/package.json' | ConvertFrom-Json).version
if ($prismaVersion -ne '6.19.3') { throw 'This runner requires the installed Prisma 6.19.3 client.' }
foreach ($command in @('psql.exe','pg_dump.exe','pg_restore.exe','node.exe')) { if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "Required command unavailable: $command" } }
$schemaEngine = Join-Path $root 'node_modules/@prisma/engines/schema-engine-windows.exe'
$queryEngine = Join-Path $root 'node_modules/@prisma/engines/query_engine-windows.dll.node'
if (-not (Test-Path $schemaEngine) -or -not (Test-Path $queryEngine) -or -not (Test-Path 'node_modules/.prisma/client/query_engine-windows.dll.node')) { throw 'Installed engine-backed Prisma binaries are missing.' }

$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGHOSTADDR','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGTARGETSESSIONATTRS','AWFISHUB_COUNSELOR_PG_URL','AWFISHUB_COUNSELOR_RUNTIME_URL','AWFISHUB_COUNSELOR_FIXTURE_SUITE','AWFISHUB_COUNSELOR_FOUNDER_ID','AWFISHUB_COUNSELOR_EMPLOYEE_ID','AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID','AWFISHUB_COUNSELOR_COURSE_ID','AWFISHUB_COUNSELOR_BATCH_ID','AWFISHUB_COUNSELOR_COURSE_CODE','AWFISHUB_COUNSELOR_BATCH_CODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_QUERY_ENGINE_LIBRARY','PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING')
$saved = @{}; foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
$ownerCredential=$null; $runtimeCredential=$null; $backupCredential=$null; $backupPassword=$null; $ownerPassword=$null; $runtimePassword=$null; $ownerSecret=$null; $runtimeSecret=$null
$ownerPtr=[IntPtr]::Zero; $runtimePtr=[IntPtr]::Zero; $backupPtr=[IntPtr]::Zero

function Write-Safe([object[]]$Lines) {
  foreach($line in $Lines) { $safe=[string]$line; foreach($secret in @($ownerPassword,$runtimePassword,$backupPassword,$ownerSecret,$runtimeSecret)) { if($secret) { $safe=$safe.Replace($secret,'<redacted>') } }; $safe=[regex]::Replace($safe,'(?i)(postgres(?:ql)?://)[^\s/@]+:[^\s/@]+@','$1<redacted>@'); if($safe.Trim()) { Write-Host $safe } }
}
function Write-NativeDiagnostics($Result) {
  Write-Safe @(([string]$Result.StdOut -split "`r?`n") + ([string]$Result.StdErr -split "`r?`n"))
}
function Invoke-Psql([string]$Database,[string]$Query,[string[]]$ExpectedKeys,[string]$Context='PostgreSQL verification') {
  $args=@('-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$env:PGUSER,'-d',$Database,'-c',$Query)
  $result=Invoke-NativeCapture 'psql.exe' $args
  try { return Convert-VerificationJson -Result $result -ExpectedKeys $ExpectedKeys -Context $Context }
  catch { Write-NativeDiagnostics $result; throw }
}
function Get-SourceHistory {
  $rows=@(); foreach($directory in $migrationDirs) { $file=Join-Path $directory.FullName 'migration.sql'; $rows += [pscustomobject]@{Name=$directory.Name;Checksum=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()} }; return ,$rows
}
function Assert-History([int]$Expected,[bool]$IncludeForwardFix,[bool]$AllowBatch2Rollback=$false) {
  $query=@'
SELECT json_build_object('history',(SELECT coalesce(json_agg(json_build_object('name',migration_name,'checksum',checksum,'finished',finished_at IS NOT NULL,'rolledBack',rolled_back_at IS NOT NULL) ORDER BY migration_name),'[]'::json) FROM public."_prisma_migrations"),'unresolved',(SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL),'rolledBack',(SELECT count(*) FROM public."_prisma_migrations" WHERE rolled_back_at IS NOT NULL))::text;
'@
  $state=Invoke-Psql $dbName $query @('history','unresolved','rolledBack') 'migration-history verification'
  $history=@($state.history); $successful=@($history | Where-Object { $_.finished -and -not $_.rolledBack }); if($successful.Count -ne $Expected -or [int]$state.unresolved -ne 0) { throw "Expected $Expected successful migrations and zero unresolved." }
  $rollbackRows=@($history | Where-Object { $_.rolledBack }); if($rollbackRows.Count -gt 0) { if(-not $AllowBatch2Rollback -or $rollbackRows.Count -ne 1 -or $rollbackRows[0].name -cne $batch2MigrationName) { throw 'Unexpected historical rolled-back migration attempt.' } }
  $sources=Get-SourceHistory; if(-not $IncludeForwardFix) { $sources=@($sources | Where-Object { $_.Name -cne $migrationName }) }
  if($sources.Count -lt $Expected) { throw 'Repository migration source count is below the expected target history.' }
  $sources=@($sources | Select-Object -First $Expected)
  foreach($source in $sources) { $row=@($successful | Where-Object { $_.name -ceq $source.Name }); if($row.Count -ne 1 -or $row[0].checksum.ToLowerInvariant() -cne $source.Checksum) { throw "Migration name/checksum verification failed: $($source.Name)." } }
  Write-Host "PASS: $Expected successful migration names and checksums; zero unresolved; $($rollbackRows.Count) permitted historical rollback(s)."
}
function Assert-FailedBatch2RecoveryState {
  $query=@'
SELECT json_build_object(
 'history',(SELECT coalesce(json_agg(json_build_object('name',migration_name,'checksum',checksum,'finished',finished_at IS NOT NULL,'rolledBack',rolled_back_at IS NOT NULL,'steps',applied_steps_count) ORDER BY migration_name),'[]'::json) FROM public."_prisma_migrations"),
 'unresolved',(SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL),
 'tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ('CounselingSession','CounselorFollowUp','CounselorOperationHistory','AdmissionApplication','CounselorAdmissionHistory')),
 'functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('counselor_batch2_session_guard','counselor_batch2_followup_guard','counselor_batch2_operation_history','counselor_batch2_admission_guard','counselor_batch2_admission_history','counselor_batch2_history_immutable')),
 'indexes',(SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN ('CounselingSession_inquiry_time_idx','CounselingSession_owner_time_status_idx','CounselorFollowUp_owner_status_due_idx','CounselorFollowUp_inquiry_due_idx','CounselorOperationHistory_inquiry_created_idx','CounselorOperationHistory_entity_created_idx','AdmissionApplication_owner_status_idx','AdmissionApplication_inquiry_status_idx','AdmissionApplication_batch_status_idx','AdmissionApplication_one_active_per_inquiry','CounselorAdmissionHistory_admission_created_idx')),
 'policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('CounselingSession','CounselorFollowUp','CounselorOperationHistory','AdmissionApplication','CounselorAdmissionHistory')),
 'triggers',(SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND t.tgname IN ('CounselingSession_guard','CounselingSession_history','CounselorFollowUp_guard','CounselorFollowUp_history','CounselorOperationHistory_immutable','AdmissionApplication_guard','AdmissionApplication_history','CounselorAdmissionHistory_immutable')),
 'batch2Permissions',(SELECT count(*) FROM public."Permission" WHERE code LIKE 'counselor.sessions.%' OR code LIKE 'counselor.followups.%' OR code LIKE 'counselor.admissions.%' OR code='counselor.oversight.view'),
 'conversionFunctionChanged',(SELECT position('counselor_admission_conversion_id' in pg_get_functiondef('public.counselor_inquiry_integrity_guard()'::regprocedure))>0)
)::text;
'@
  $state=Invoke-Psql $dbName $query @('history','unresolved','tables','functions','indexes','policies','triggers','batch2Permissions','conversionFunctionChanged') 'failed Migration 44 rollback-safety verification'
  $history=@($state.history); $successful=@($history | Where-Object { $_.finished -and -not $_.rolledBack }); $attempts=@($history | Where-Object { $_.name -ceq $batch2MigrationName -and -not $_.rolledBack })
  if($successful.Count -ne 43 -or [int]$state.unresolved -ne 1 -or $attempts.Count -ne 1 -or $attempts[0].finished -or [int]$attempts[0].steps -ne 0) { throw 'Recovery requires exactly the verified 43 successful baseline and one unfinished zero-step Migration 44 attempt.' }
  $sources=Get-SourceHistory; $migration44Source=@($sources | Where-Object { $_.Name -ceq $batch2MigrationName }); if($migration44Source.Count -ne 1) { throw 'Corrected Migration 44 source is missing or duplicated.' }
  $failedChecksum=[string]$attempts[0].checksum; $correctedChecksum=[string]$migration44Source[0].Checksum
  if($failedChecksum -notmatch '^[0-9a-fA-F]{64}$' -or $failedChecksum -ceq $correctedChecksum) { throw 'Expected failed Migration 44 checksum to differ from the corrected source checksum.' }
  if([int]$state.tables -ne 0 -or [int]$state.functions -ne 0 -or [int]$state.indexes -ne 0 -or [int]$state.policies -ne 0 -or [int]$state.triggers -ne 0 -or [int]$state.batch2Permissions -ne 0 -or $state.conversionFunctionChanged) { throw 'Migration 44 partial objects, catalog changes, or function replacement remain; refusing rollback resolution.' }
  $baselineSources=@($sources | Select-Object -First 43); foreach($source in $baselineSources) { $row=@($successful | Where-Object { $_.name -ceq $source.Name }); if($row.Count -ne 1 -or $row[0].checksum.ToLowerInvariant() -cne $source.Checksum) { throw "Pre-Migration 44 checksum mismatch: $($source.Name)." } }
  Write-Host "PASS: all 43 successful checksums match; failed Migration 44 checksum $failedChecksum differs from corrected source $correctedChecksum; no successful Migration 44 row or partial changes remain."
}
function Assert-Identity([string]$Login) {
  $query=@'
SELECT json_build_object('db',current_database(),'user',current_user,'sessionUser',session_user,'owner',pg_get_userbyid(d.datdba),'port',inet_server_port(),'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8'),'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8'),'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false))::text FROM pg_database d WHERE d.datname=current_database();
'@
  $state=Invoke-Psql $dbName $query @('db','user','sessionUser','owner','port','serverLoopback','clientLoopback','ssl') 'database identity verification'
  if($state.db -cne $dbName -or $state.user -cne $Login -or $state.sessionUser -cne $Login -or $state.owner -cne $ownerName -or [int]$state.port -ne 5432 -or -not $state.serverLoopback -or -not $state.clientLoopback -or $state.ssl) { throw "Connection identity failed for expected login $Login." }
}
function Assert-RuntimeContract([bool]$RequireInquiryGrants=$false,[bool]$RequireBatch2=$false) {
  Set-CounselorPgCredential -Login $runtimeName -Password $runtimePassword -Database $dbName
  Assert-Identity $runtimeName
  $query=@'
SELECT json_build_object('superuser',r.rolsuper,'createdb',r.rolcreatedb,'createrole',r.rolcreaterole,'replication',r.rolreplication,'bypassrls',r.rolbypassrls,'schemaCreate',has_schema_privilege(current_user,'public','CREATE'),'appMember',pg_has_role(current_user,'awfishub_app','MEMBER'),'operatorMember',pg_has_role(current_user,'awfishub_operator','MEMBER'),'systemMember',pg_has_role(current_user,'awfishub_rbac_system','MEMBER'),'membershipCount',(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid),'studentInquirySelect',coalesce(has_table_privilege(current_user,to_regclass('public."StudentInquiry"'),'SELECT'),false),'studentInquiryInsert',coalesce(has_table_privilege(current_user,to_regclass('public."StudentInquiry"'),'INSERT'),false),'studentInquiryUpdate',coalesce(has_table_privilege(current_user,to_regclass('public."StudentInquiry"'),'UPDATE'),false),'studentInquiryDelete',coalesce(has_table_privilege(current_user,to_regclass('public."StudentInquiry"'),'DELETE'),false),'counselorActorHelperExecute',coalesce(has_function_privilege(current_user,'public.counselor_inquiry_assert_actor()','EXECUTE'),false))::text FROM pg_roles r WHERE r.rolname=current_user;
'@
  $state=Invoke-Psql $dbName $query @('superuser','createdb','createrole','replication','bypassrls','schemaCreate','appMember','operatorMember','systemMember','membershipCount','studentInquirySelect','studentInquiryInsert','studentInquiryUpdate','studentInquiryDelete','counselorActorHelperExecute') 'restricted-runtime privilege verification'
  if($state.superuser -or $state.createdb -or $state.createrole -or $state.replication -or $state.bypassrls -or $state.schemaCreate -or -not $state.appMember -or $state.operatorMember -or $state.systemMember -or [int]$state.membershipCount -ne 1) { throw 'Restricted runtime role attributes or membership are invalid.' }
  if($RequireInquiryGrants) { if(-not $state.studentInquirySelect -or -not $state.studentInquiryInsert -or -not $state.studentInquiryUpdate -or $state.studentInquiryDelete -or -not $state.counselorActorHelperExecute) { throw 'Restricted runtime inquiry table/function privileges are incorrect.' } }
  if($RequireBatch2) {
    $batch2Query=@'
SELECT json_build_object('sessionSelect',has_table_privilege(current_user,to_regclass('public."CounselingSession"'),'SELECT'),'sessionInsert',has_table_privilege(current_user,to_regclass('public."CounselingSession"'),'INSERT'),'sessionDelete',has_table_privilege(current_user,to_regclass('public."CounselingSession"'),'DELETE'),'followupSelect',has_table_privilege(current_user,to_regclass('public."CounselorFollowUp"'),'SELECT'),'admissionSelect',has_table_privilege(current_user,to_regclass('public."AdmissionApplication"'),'SELECT'),'historyUpdate',has_table_privilege(current_user,to_regclass('public."CounselorAdmissionHistory"'),'UPDATE'))::text;
'@
    $batch2=Invoke-Psql $dbName $batch2Query @('sessionSelect','sessionInsert','sessionDelete','followupSelect','admissionSelect','historyUpdate') 'Batch 2 restricted-runtime privileges'
    if(-not $batch2.sessionSelect -or -not $batch2.sessionInsert -or $batch2.sessionDelete -or -not $batch2.followupSelect -or -not $batch2.admissionSelect -or $batch2.historyUpdate) { throw 'Batch 2 restricted-runtime grants do not match the migration contract.' }
  }
  Write-Host 'PASS: restricted-runtime authentication, role topology, and database privileges.'
}
function Assert-CounselorSchema {
  $query=@'
SELECT json_build_object('tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('StudentInquiry','CounselorInquiryAssignmentHistory','CounselorInquiryStatusHistory','CounselorInquiryActivity')),'rls',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('StudentInquiry','CounselorInquiryAssignmentHistory','CounselorInquiryStatusHistory','CounselorInquiryActivity') AND c.relrowsecurity),'indexes',(SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN ('StudentInquiry_assignee_status_updated_idx','StudentInquiry_status_created_idx','StudentInquiry_mobile_normalized_idx','StudentInquiry_email_normalized_idx')),'permissions',(SELECT count(*) FROM public."Permission" WHERE code LIKE 'counselor.inquiries.%'))::text;
'@
  $state=Invoke-Psql $dbName $query @('tables','rls','indexes','permissions') 'Counselor schema verification'
  if([int]$state.tables -ne 4 -or [int]$state.rls -ne 4 -or [int]$state.indexes -ne 4 -or [int]$state.permissions -ne 6) { throw 'Counselor schema/RLS/index/catalogue verification failed.' }
  Write-Host 'PASS: Counselor tables, indexes, permissions, and RLS.'
}
function Assert-Batch2Schema {
  $query=@'
SELECT json_build_object('tables',(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname IN ('CounselingSession','CounselorFollowUp','CounselorOperationHistory','AdmissionApplication','CounselorAdmissionHistory')),'rls',(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('CounselingSession','CounselorFollowUp','CounselorOperationHistory','AdmissionApplication','CounselorAdmissionHistory') AND relrowsecurity),'functions',(SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('counselor_batch2_session_guard','counselor_batch2_followup_guard','counselor_batch2_operation_history','counselor_batch2_admission_guard','counselor_batch2_admission_history','counselor_batch2_history_immutable')),'activeAdmissionIndex',(SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname='AdmissionApplication_one_active_per_inquiry'))::text;
'@
  $state=Invoke-Psql $dbName $query @('tables','rls','functions','activeAdmissionIndex') 'Counselor Batch 2 schema verification'
  if([int]$state.tables -ne 5 -or [int]$state.rls -ne 5 -or [int]$state.functions -ne 6 -or [int]$state.activeAdmissionIndex -ne 1) { throw 'Counselor Batch 2 tables, RLS, trigger functions, or active-admission uniqueness failed verification.' }
  Write-Host 'PASS: Batch 2 schema, RLS, integrity triggers, and active-admission uniqueness.'
}
function Assert-BackupAuthority {
  $query=@'
SELECT json_build_object('canLogin',r.rolcanlogin,'superuser',r.rolsuper,'bypassRls',r.rolbypassrls,
 'databaseConnect',has_database_privilege(current_user,current_database(),'CONNECT'),
 'schemaUsage',has_schema_privilege(current_user,'public','USAGE'),
 'employeeDocumentSelect',has_table_privilege(current_user,to_regclass('public."EmployeeDocument"'),'SELECT'),
 'employeeDocumentForcedRls',coalesce((SELECT c.relforcerowsecurity FROM pg_class c WHERE c.oid=to_regclass('public."EmployeeDocument"')),false))::text
FROM pg_roles r WHERE r.rolname=current_user;
'@
  $state=Invoke-Psql $dbName $query @('canLogin','superuser','bypassRls','databaseConnect','schemaUsage','employeeDocumentSelect','employeeDocumentForcedRls') 'postgres backup privilege verification'
  if(-not $state.canLogin -or -not $state.superuser -or -not $state.databaseConnect -or -not $state.schemaUsage -or -not $state.employeeDocumentSelect -or -not $state.employeeDocumentForcedRls) { throw 'The existing postgres identity lacks verified complete-dump privileges for the forced-RLS EmployeeDocument table.' }
  Write-Host 'PASS: postgres superuser can read the exact database and forced-RLS EmployeeDocument for a complete dump.'
}
function Test-Batch2MigrationRollback {
  $sql=[System.IO.File]::ReadAllText((Resolve-Path $migrationFile))
  $commitMatches=[regex]::Matches($sql,'(?m)^COMMIT;\s*$')
  if($commitMatches.Count -ne 1) { throw 'Migration transactional dry-run requires exactly one terminal COMMIT.' }
  $dryRun=[regex]::Replace($sql,'(?m)^COMMIT;\s*$','ROLLBACK;')
  $tempFile=Join-Path ([System.IO.Path]::GetTempPath()) ("awfishub-m44-rollback-{0}.sql" -f [Guid]::NewGuid().ToString('N'))
  try {
    [System.IO.File]::WriteAllText($tempFile,$dryRun,(New-Object System.Text.UTF8Encoding($false)))
    Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
    $result=Invoke-NativeCapture 'psql.exe' @('-X','-q','-w','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$ownerName,'-d',$dbName,'-f',$tempFile)
    if($result.ExitCode -ne 0) { Write-NativeDiagnostics $result; throw 'Transactional Migration 44 dry-run failed and was rolled back by the session; refusing resolution/deployment.' }
    Write-Host 'PASS: corrected Migration 44 executed transactionally and its DDL/catalog/data changes were rolled back.'
  } finally { Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue }
}
function Invoke-IntegrationTwice([string]$TestPath='src/lib/counselor-inquiries.pg.test.ts',[string]$FixtureSuite='counselor-b1',[int]$RunCount=2) {
  $ownerUser=[Uri]::EscapeDataString($ownerName); $runtimeUser=[Uri]::EscapeDataString($runtimeName)
  $ownerUrl="postgresql://${ownerUser}:${ownerSecret}@127.0.0.1:5432/${dbName}?schema=public&sslmode=disable"; $runtimeUrl="postgresql://${runtimeUser}:${runtimeSecret}@127.0.0.1:5432/${dbName}?schema=public&sslmode=disable"
  $env:PRISMA_SCHEMA_ENGINE_BINARY=$schemaEngine; $env:PRISMA_QUERY_ENGINE_LIBRARY=$queryEngine
  $env:AWFISHUB_COUNSELOR_PG_URL=$ownerUrl; $env:AWFISHUB_COUNSELOR_RUNTIME_URL=$runtimeUrl
  $env:AWFISHUB_COUNSELOR_FIXTURE_SUITE=$FixtureSuite
  $env:DATABASE_URL=$runtimeUrl; $env:DIRECT_URL=$ownerUrl
  for($run=1;$run -le $RunCount;$run++) {
    Write-Host "START: Counselor PostgreSQL integration $run of $RunCount."
    $fixtureNames=@('AWFISHUB_COUNSELOR_FOUNDER_ID','AWFISHUB_COUNSELOR_EMPLOYEE_ID','AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID','AWFISHUB_COUNSELOR_COURSE_ID','AWFISHUB_COUNSELOR_BATCH_ID','AWFISHUB_COUNSELOR_COURSE_CODE','AWFISHUB_COUNSELOR_BATCH_CODE')
    foreach($name in $fixtureNames) { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
    $provision=Invoke-NativeCapture 'node.exe' @('--import','tsx','scripts/qa/counselor-batch1-fixtures.ts','provision')
    if($provision.ExitCode -ne 0) { Write-NativeDiagnostics $provision; throw "Synthetic Counselor fixtures could not be created for run $run (exit $($provision.ExitCode))." }
    try {
      $fixtureText=([string]$provision.StdOut).Trim()
      try { $fixture=$fixtureText | ConvertFrom-Json -ErrorAction Stop } catch { throw 'Synthetic fixture helper returned invalid identity data.' }
      $fixtureMap=@{ AWFISHUB_COUNSELOR_FOUNDER_ID=[string]$fixture.founderId; AWFISHUB_COUNSELOR_EMPLOYEE_ID=[string]$fixture.counselorId; AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID=[string]$fixture.otherCounselorId }
      if($FixtureSuite -eq 'counselor-b2') { $fixtureMap.AWFISHUB_COUNSELOR_COURSE_ID=[string]$fixture.courseId; $fixtureMap.AWFISHUB_COUNSELOR_BATCH_ID=[string]$fixture.batchId; $fixtureMap.AWFISHUB_COUNSELOR_COURSE_CODE=[string]$fixture.courseCode; $fixtureMap.AWFISHUB_COUNSELOR_BATCH_CODE=[string]$fixture.batchCode }
      foreach($name in $fixtureNames) {
        if($name -like '*_COURSE_CODE' -or $name -like '*_BATCH_CODE') { if($FixtureSuite -eq 'counselor-b2' -and -not $fixtureMap[$name]) { throw 'Fixture helper omitted the run-unique academic fixture code.' }; [Environment]::SetEnvironmentVariable($name,$fixtureMap[$name],'Process'); continue }
        if($FixtureSuite -eq 'counselor-b2' -or $name -notlike '*_COURSE_ID' -and $name -notlike '*_BATCH_ID') { if($fixtureMap[$name] -notmatch '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$') { throw 'Fixture helper did not return verified UUID identities.' } }
        [Environment]::SetEnvironmentVariable($name,$fixtureMap[$name],'Process')
      }
      if(@(@($fixtureMap.Values | Where-Object { $_ -match '^[0-9a-fA-F-]{36}$' }) | Select-Object -Unique).Count -ne $(if($FixtureSuite -eq 'counselor-b2'){5}else{3})) { throw 'Fixture helper returned duplicate identities.' }
      Set-CounselorPgCredential -Login $runtimeName -Password $runtimePassword -Database $dbName
      $args=@('--import','tsx','--test','--test-reporter=tap','--test-concurrency=1',$TestPath)
      $result=Invoke-NativeCapture 'node.exe' $args
      if($result.ExitCode -ne 0) { Write-NativeDiagnostics $result; throw "Counselor integration run $run failed (exit $($result.ExitCode))." }
      Write-Safe @(([string]$result.StdOut -split "`r?`n") + ([string]$result.StdErr -split "`r?`n"))
      $tap=[string]$result.StdOut
      if($tap -notmatch "(?m)^# pass [1-9][0-9]*\s*$" -or $tap -notmatch "(?m)^# fail 0\s*$" -or $tap -notmatch "(?m)^# skipped 0\s*$" -or $tap -notmatch "(?m)^# cancelled 0\s*$" -or $tap -notmatch "(?m)^# todo 0\s*$") { throw "Counselor integration run $run did not report a nonzero passing count with zero failures, skips, cancellations, and todos." }
      Write-Host "PASS: Counselor PostgreSQL integration $run of $RunCount."
    } finally {
      Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
      $cleanup=Invoke-NativeCapture 'node.exe' @('--import','tsx','scripts/qa/counselor-batch1-fixtures.ts','cleanup')
      if($cleanup.ExitCode -ne 0) { Write-NativeDiagnostics $cleanup; throw "Synthetic Counselor fixture cleanup failed after integration run $run." }
      Write-Safe @(([string]$cleanup.StdOut -split "`r?`n") + ([string]$cleanup.StdErr -split "`r?`n"))
      foreach($name in $fixtureNames) { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
    }
  }
}

try {
  $ownerCredential=Get-Credential -UserName $ownerName -Message 'Local migration owner for 127.0.0.1:5432 only'; if(-not $ownerCredential -or $ownerCredential.UserName -cne $ownerName) { throw 'Exact migration-owner credential is required.' }
  $runtimeCredential=Get-Credential -UserName $runtimeName -Message 'Restricted runtime for the approved local validation database'; if(-not $runtimeCredential -or $runtimeCredential.UserName -cne $runtimeName) { throw 'Exact restricted-runtime credential is required.' }
  $ownerPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password); $ownerPassword=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPtr)
  $runtimePtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password); $runtimePassword=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($runtimePtr)
  $ownerSecret=[Uri]::EscapeDataString($ownerPassword); $runtimeSecret=[Uri]::EscapeDataString($runtimePassword)
  $env:PGHOST='127.0.0.1'; $env:PGPORT='5432'; $env:PGSSLMODE='disable'; Remove-Item Env:PGHOSTADDR,Env:PGOPTIONS,Env:PGSERVICE,Env:PGSERVICEFILE,Env:PGTARGETSESSIONATTRS -ErrorAction SilentlyContinue
  Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
  Assert-Identity $ownerName
  if($mode -eq 'Auto') {
    $selected=$null
    try { Assert-History 42 $false; throw 'Batch 1 deployment path is disabled because the Batch 2 migration source is now present; no migration was run.' } catch { if($_.Exception.Message -like 'Batch 1 deployment path is disabled*') { throw }; $baseline42Failure=$_.Exception.Message }
    if(-not $selected) { try { Assert-History 43 $true; $selected='IntegrationOnly' } catch { throw 'Automatic mode found neither the exact verified 42-migration Counselor state nor the exact verified 43-migration actor-helper ACL repair.' } }
    $mode=$selected
    Write-Host "PASS: migration history selected $mode."
  }
  if($mode -eq 'ApplyAndTest') { throw 'Batch 1 migration deployment is disabled; use the reviewed Batch 2 mode only after separate authorization.' }
  if($mode -eq 'Batch2RecoverAndTest') { Assert-FailedBatch2RecoveryState; Assert-CounselorSchema; Write-Host 'PASS: failed Migration 44 is safe to resolve only after verified backup.' }
  elseif($mode -eq 'Batch2ApplyAndTest') { Assert-History 43 $true; Assert-CounselorSchema; Write-Host 'PASS: verified 43-migration baseline; only Counselor Batch 2 is pending.' }
  elseif($mode -in @('Batch2IntegrationOnly','AnalyticsIntegrationOnly')) { Assert-History 44 $true $true; Assert-CounselorSchema; Assert-Batch2Schema }
  elseif($mode -eq 'PreflightOnly') { Assert-History 43 $true; Assert-CounselorSchema }
  else { Assert-History 43 $true; Assert-CounselorSchema }
  Assert-RuntimeContract ($mode -in @('IntegrationOnly','Batch2IntegrationOnly','AnalyticsIntegrationOnly')) ($mode -in @('Batch2IntegrationOnly','AnalyticsIntegrationOnly'))
  if($mode -eq 'PreflightOnly') { Write-Host 'PASS: read-only Counselor Batch 1 preflight complete.'; return }
  if($mode -eq 'IntegrationOnly') { Invoke-IntegrationTwice; return }
  if($mode -eq 'Batch2IntegrationOnly') { Invoke-IntegrationTwice 'src/lib/counselor-batch2.pg.test.ts' 'counselor-b2'; return }
  if($mode -eq 'AnalyticsIntegrationOnly') { Invoke-IntegrationTwice 'src/lib/counselor-analytics.pg.test.ts' 'counselor-b2' 1; return }

  # The runtime preflight changes PGUSER and PGPASSWORD. Restore the raw
  # migration-owner credentials before the backup and verify that connection.
  Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
  Assert-Identity $ownerName
  # Create a fresh private backup directory; do not rewrite old backup ACLs.
  $archiveRoot=Join-Path $env:LOCALAPPDATA 'AWfisHub\counselor-actor-helper-backups'
  New-Item -ItemType Directory -Path $archiveRoot -Force | Out-Null
  $backupTarget=if($mode -in @('Batch2ApplyAndTest','Batch2RecoverAndTest')){'pre-44'}else{'pre-43'}
  $archiveDir=Join-Path $archiveRoot ("$backupTarget-{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $archiveDir -ErrorAction Stop | Out-Null
  $userSid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid=[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  if (-not $userSid) { throw 'Cannot identify the current Windows user; migration was not started.' }
  $dacl=[System.Security.AccessControl.DirectorySecurity]::new()
  $dacl.SetAccessRuleProtection($true,$false)
  $inheritance=[System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
  $fullControl=[System.Security.AccessControl.FileSystemRights]::FullControl
  $allow=[System.Security.AccessControl.AccessControlType]::Allow
  foreach ($sid in @($userSid,$systemSid)) {
    $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,$fullControl,$inheritance,[System.Security.AccessControl.PropagationFlags]::None,$allow)
    $dacl.AddAccessRule($rule)
  }
  # Apply and read back only the DACL, not the privileged SACL/audit section.
  [System.IO.Directory]::SetAccessControl($archiveDir,$dacl)
  $accessSection=[System.Security.AccessControl.AccessControlSections]::Access
  $verifiedAcl=[System.IO.Directory]::GetAccessControl($archiveDir,$accessSection)
  $rules=@($verifiedAcl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]))
  $allowedSids=@($userSid.Value,$systemSid.Value) | Select-Object -Unique
  if (-not $verifiedAcl.AreAccessRulesProtected -or $rules.Count -ne @($allowedSids).Count) { throw 'Private backup directory ACL verification failed; migration was not started.' }
  foreach ($sid in $allowedSids) {
    $matching=@($rules | Where-Object { $_.IdentityReference.Value -eq $sid -and -not $_.IsInherited -and $_.AccessControlType -eq $allow -and $_.FileSystemRights -eq $fullControl -and $_.InheritanceFlags -eq $inheritance -and $_.PropagationFlags -eq [System.Security.AccessControl.PropagationFlags]::None })
    if ($matching.Count -ne 1) { throw 'Private backup directory ACL verification failed; migration was not started.' }
  }
  Write-Host 'PASS: private backup directory access permissions verified.'
  $backup=Join-Path $archiveDir ("counselor-$backupTarget.dump")
  $backupCredential=Get-Credential -UserName 'postgres' -Message 'Existing local PostgreSQL administrator; backup and read-only archive verification only'
  if(-not $backupCredential -or $backupCredential.UserName -cne 'postgres') { throw 'The exact existing postgres backup identity is required; no backup or migration was started.' }
  $backupPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
  try { $backupPassword=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPtr) }
  finally { if($backupPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr); $backupPtr=[IntPtr]::Zero } }
  if([string]::IsNullOrEmpty($backupPassword)) { throw 'The postgres backup password cannot be empty.' }
  # The privileged identity is confined to read-only verification and pg_dump.
  Set-CounselorPgCredential -Login 'postgres' -Password $backupPassword -Database $dbName
  $backupIdentity=Invoke-Psql $dbName "SELECT json_build_object('db',current_database(),'user',current_user,'sessionUser',session_user,'owner',pg_get_userbyid(datdba),'port',inet_server_port(),'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8'),'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8'),'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false))::text FROM pg_database WHERE datname=current_database();" @('db','user','sessionUser','owner','port','serverLoopback','clientLoopback','ssl') 'pre-migration backup identity verification'
  if($backupIdentity.db -cne $dbName -or $backupIdentity.user -cne 'postgres' -or $backupIdentity.sessionUser -cne 'postgres' -or $backupIdentity.owner -cne $ownerName -or [int]$backupIdentity.port -ne 5432 -or -not $backupIdentity.serverLoopback -or -not $backupIdentity.clientLoopback -or $backupIdentity.ssl) { throw 'Backup connection did not match the exact local database, postgres login, owner, port, and loopback contract.' }
  Assert-BackupAuthority
  # Preserve ownership and ACL metadata in the custom-format archive.
  $dumpArgs=@('-Fc','-w',"--file=$backup",'--host=127.0.0.1','--port=5432','--username=postgres',"--dbname=$dbName")
  $dump=Invoke-NativeCapture 'pg_dump.exe' $dumpArgs
  if($dump.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $backup -PathType Leaf) -or (Get-Item -LiteralPath $backup).Length -le 0) { Write-Host 'pg_dump diagnostics (sanitized):'; Write-NativeDiagnostics $dump; throw 'Pre-migration backup failed; migration was not started.' }
  $list=Invoke-NativeCapture 'pg_restore.exe' @('--list',$backup)
  $archiveListing=[string]$list.StdOut
  if($list.ExitCode -ne 0 -or $archiveListing -notmatch 'TABLE public _prisma_migrations' -or $archiveListing -notmatch 'TABLE DATA public _prisma_migrations' -or $archiveListing -notmatch 'TABLE public TrainingSession' -or $archiveListing -notmatch 'TABLE DATA public TrainingSession' -or $archiveListing -notmatch 'TABLE DATA public Student' -or $archiveListing -notmatch 'TABLE public EmployeeDocument' -or $archiveListing -notmatch 'TABLE DATA public EmployeeDocument' -or $archiveListing -notmatch 'TABLE public StudentInquiry' -or $archiveListing -notmatch 'TABLE DATA public StudentInquiry') { Write-NativeDiagnostics $list; throw 'Backup archive is unreadable or missing required database, Trainer, EmployeeDocument, or Counselor inquiry entries; migration was not started.' }
  $archiveHash=(Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLowerInvariant()
  if(-not $archiveHash -or $archiveHash.Length -ne 64) { throw 'Backup SHA-256 verification failed; migration was not started.' }
  Write-Host "PASS: verified custom-format backup ($((Get-Item $backup).Length) bytes); SHA-256 $archiveHash. Archive readability checked; no restore test was performed."
  if($mode -eq 'Batch2RecoverAndTest') { Test-Batch2MigrationRollback; Assert-FailedBatch2RecoveryState }
  # Leave the backup-only identity before any migration-engine or application operation.
  Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
  Assert-Identity $ownerName
  $ownerUrl="postgresql://$([Uri]::EscapeDataString($ownerName)):$ownerSecret@127.0.0.1:5432/$dbName`?schema=public&sslmode=disable"
  $env:DATABASE_URL=$ownerUrl; $env:DIRECT_URL=$ownerUrl
  $env:PRISMA_SCHEMA_ENGINE_BINARY=$schemaEngine; $env:PRISMA_QUERY_ENGINE_LIBRARY=$queryEngine; $env:PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING='1'
  if($mode -eq 'Batch2RecoverAndTest') {
    $resolve=Invoke-NativeCapture 'node.exe' @('node_modules/prisma/build/index.js','migrate','resolve','--rolled-back',$batch2MigrationName)
    if($resolve.ExitCode -ne 0) { Write-NativeDiagnostics $resolve; throw 'Prisma failed to mark the confirmed zero-step Migration 44 attempt rolled back; migration deploy was not started.' }
    Write-Safe @(([string]$resolve.StdOut -split "`r?`n") + ([string]$resolve.StdErr -split "`r?`n"))
    Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
    Assert-Identity $ownerName
    Assert-History 43 $true $true
    Assert-CounselorSchema
  }
  $deploy=Invoke-NativeCapture 'node.exe' @('node_modules/prisma/build/index.js','migrate','deploy')
  if($deploy.ExitCode -ne 0) { Write-NativeDiagnostics $deploy; throw 'Prisma migrate deploy failed; inspect migration status before retrying.' }
  Write-Safe @(([string]$deploy.StdOut -split "`r?`n") + ([string]$deploy.StdErr -split "`r?`n"))
  Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName
  Assert-Identity $ownerName
  if($mode -in @('Batch2ApplyAndTest','Batch2RecoverAndTest')) {
    Assert-History 44 $true ($mode -eq 'Batch2RecoverAndTest'); Assert-CounselorSchema; Assert-Batch2Schema; Assert-RuntimeContract $true $true
    Invoke-IntegrationTwice 'src/lib/counselor-batch2.pg.test.ts' 'counselor-b2'
    Write-Host 'PASS: Counselor Batch 2 migration verified; both restricted-runtime integration runs passed.'
  } else {
    Assert-History 43 $true; Assert-CounselorSchema; Assert-RuntimeContract $true; Invoke-IntegrationTwice
    Write-Host 'PASS: Counselor actor-helper ACL repair verified; both restricted-runtime PostgreSQL integration runs passed.'
  }
} finally {
  foreach($name in $savedNames) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
  if($ownerPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPtr) }; if($runtimePtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($runtimePtr) }; if($backupPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr) }
  if($ownerCredential) { $ownerCredential.Password.Dispose() }; if($runtimeCredential) { $runtimeCredential.Password.Dispose() }; if($backupCredential) { $backupCredential.Password.Dispose() }
  $ownerPassword=$null; $runtimePassword=$null; $backupPassword=$null; $ownerSecret=$null; $runtimeSecret=$null
}
