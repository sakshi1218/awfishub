[CmdletBinding()]
param([switch]$RegressionOnly,[switch]$Batch2,[switch]$Batch3)

$ErrorActionPreference = 'Stop'
$dbName = 'awfishub_trainer_batch3_validation_v2'
$ownerName = 'awfishub_dev'
$runtimeName = 'awfishub_t_app'
$selectedBatches = @(@($Batch2,$Batch3) | Where-Object { $_ }).Count
if ($selectedBatches -gt 1) { throw 'Choose only one of -Batch2 or -Batch3.' }
$salesMigration = if ($Batch3) { '20261227100000_sales_batch3_targets_analytics' } elseif ($Batch2) { '20261226100000_sales_batch2_commercial' } else { '20261225100000_sales_batch1' }
$baselineCount = if ($Batch3) { 46 } elseif ($Batch2) { 45 } else { 44 }
$expectedCount = $baselineCount + 1
$historyRollback = '20261224100000_counselor_batch2_operations'
$tempSql = $null
$manifestPath = Join-Path ([IO.Path]::GetTempPath()) ("awfishub-sales{0}-{1}.json" -f $expectedCount,$dbName)
$runnerManifest = $null
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$schemaEngine = Join-Path $root 'node_modules/@prisma/engines/schema-engine-windows.exe'
$queryEngine = Join-Path $root 'node_modules/@prisma/engines/query_engine-windows.dll.node'
$prismaClientEngine = Join-Path $root 'node_modules/.prisma/client/query_engine-windows.dll.node'
$sharedPgModule = Join-Path $PSScriptRoot 'local-postgres-validation.psm1'
Import-Module -Name $sharedPgModule -Force
$ownerCredential = $null; $runtimeCredential = $null
$ownerPointer = [IntPtr]::Zero; $runtimePointer = [IntPtr]::Zero
$ownerPassword = $null; $runtimePassword = $null; $ownerSecret = $null; $runtimeSecret = $null
$ownerUrl = $null; $runtimeUrl = $null

function Get-SalesBatch1Action {
  param([int]$Successful,[int]$Unresolved,[string[]]$RollbackNames,[int]$Baseline=44)
  if ($Unresolved -ne 0) { throw "Found $Unresolved unresolved migration row(s); inspect before resuming. No migration was started." }
  $expectedRollback = @($historyRollback)
  $actualRollback = @($RollbackNames | Sort-Object)
  if (@(Compare-Object -ReferenceObject $expectedRollback -DifferenceObject $actualRollback).Count -ne 0) { throw 'Migration history does not contain exactly the permitted historical Migration 44 rollback.' }
  if ($Successful -eq $Baseline) { return 'APPLY_AND_TEST' }
  if ($Successful -eq ($Baseline+1)) { return 'TEST_ONLY_RESUME' }
  throw "Expected exactly $Baseline migrations before apply or $($Baseline+1) after apply; found $Successful. No migration was started."
}

function Invoke-SalesBatch1Workflow {
  param(
    [Parameter(Mandatory)][int]$Successful,[Parameter(Mandatory)][int]$Unresolved,
    [Parameter(Mandatory)][string[]]$RollbackNames,
    [Parameter(Mandatory)][scriptblock]$DryRun,[Parameter(Mandatory)][scriptblock]$Apply,
    [Parameter(Mandatory)][scriptblock]$VerifyAfterApply,[Parameter(Mandatory)][scriptblock]$VerifyAlreadyApplied,
    [Parameter(Mandatory)][scriptblock]$Integration,[int]$Baseline=44
  )
  $action = Get-SalesBatch1Action -Successful $Successful -Unresolved $Unresolved -RollbackNames $RollbackNames -Baseline $Baseline
  if ($action -eq 'APPLY_AND_TEST') {
    & $DryRun
    & $Apply
    & $VerifyAfterApply
  } else {
    Write-Host "RESUME: Migration $($Baseline+1) is already successful; migration application is skipped."
    & $VerifyAlreadyApplied
  }
  & $Integration
  return $action
}

function Assert-RunnerRegression([int]$Baseline=44) {
  $runnerSource = [IO.File]::ReadAllText($PSCommandPath)
  if ($runnerSource -match "psql\.exe'[^\r\n]*'-c'") { throw 'Regression failed: runner must not send SQL through psql -c.' }
  if (-not $runnerSource.Contains("'-f',`$path") -or $runnerSource -notmatch 'UTF8Encoding\]::new\(\$false\)') { throw 'Regression failed: static SQL must use UTF-8 files and psql -f.' }
  if ($runnerSource -match 'public\.(SalesLead|SalesFollowup|CollegeContact|College|Employee|Department)\b') { throw 'Regression failed: case-sensitive PostgreSQL table identifiers must be quoted.' }
  $script:regressionCalls = [System.Collections.Generic.List[string]]::new()
  $dry = { $script:regressionCalls.Add('dry') }
  $apply = { $script:regressionCalls.Add('apply') }
  $post = { $script:regressionCalls.Add('post') }
  $resume = { $script:regressionCalls.Add('resume') }
  $test = { $script:regressionCalls.Add('integration') }
  $action = Invoke-SalesBatch1Workflow $Baseline 0 @($historyRollback) $dry $apply $post $resume $test -Baseline $Baseline
  if ($action -ne 'APPLY_AND_TEST' -or ($script:regressionCalls -join ',') -ne 'dry,apply,post,integration') { throw "Regression failed: exact $Baseline-baseline apply order." }

  $script:regressionCalls.Clear()
  $action = Invoke-SalesBatch1Workflow ($Baseline+1) 0 @($historyRollback) $dry $apply $post $resume $test -Baseline $Baseline
  if ($action -ne 'TEST_ONLY_RESUME' -or ($script:regressionCalls -join ',') -ne 'resume,integration') { throw "Regression failed: $($Baseline+1)-baseline resume must never reapply Migration $($Baseline+1)." }

  $script:regressionCalls.Clear()
  $failApply = { $script:regressionCalls.Add('apply'); throw 'simulated apply failure' }
  try { Invoke-SalesBatch1Workflow $Baseline 0 @($historyRollback) $dry $failApply $post $resume $test -Baseline $Baseline | Out-Null; throw 'Regression failed: simulated apply failure was swallowed.' } catch { if ($_.Exception.Message -notmatch 'simulated apply failure') { throw } }
  if (($script:regressionCalls -join ',') -ne 'dry,apply') { throw 'Regression failed: integration must not run after an apply failure.' }

  $script:regressionCalls.Clear()
  $failIntegration = { $script:regressionCalls.Add('integration'); throw 'simulated integration failure' }
  try { Invoke-SalesBatch1Workflow $Baseline 0 @($historyRollback) $dry $apply $post $resume $failIntegration -Baseline $Baseline | Out-Null; throw 'Regression failed: simulated integration failure was swallowed.' } catch { if ($_.Exception.Message -notmatch 'simulated integration failure') { throw } }
  $firstRun = $script:regressionCalls -join ','
  if ($firstRun -ne 'dry,apply,post,integration') { throw 'Regression failed: integration failure path.' }
  $script:regressionCalls.Clear()
  $action = Invoke-SalesBatch1Workflow ($Baseline+1) 0 @($historyRollback) $dry $apply $post $resume $test -Baseline $Baseline
  if ($action -ne 'TEST_ONLY_RESUME' -or ($script:regressionCalls -join ',') -ne 'resume,integration') { throw 'Regression failed: post-apply retry must resume tests without migration reapplication.' }

  $script:regressionCalls.Clear()
  $failPost = { $script:regressionCalls.Add('post'); throw 'simulated post-apply verification failure' }
  try { Invoke-SalesBatch1Workflow $Baseline 0 @($historyRollback) $dry $apply $failPost $resume $test -Baseline $Baseline | Out-Null; throw 'Regression failed: simulated post-apply failure was swallowed.' } catch { if ($_.Exception.Message -notmatch 'simulated post-apply verification failure') { throw } }
  if (($script:regressionCalls -join ',') -ne 'dry,apply,post') { throw 'Regression failed: integration must not run until the applied migration is verified.' }
  $script:regressionCalls.Clear()
  $action = Invoke-SalesBatch1Workflow ($Baseline+1) 0 @($historyRollback) $dry $apply $post $resume $test -Baseline $Baseline
  if ($action -ne 'TEST_ONLY_RESUME' -or ($script:regressionCalls -join ',') -ne 'resume,integration') { throw "Regression failed: post-verification retry must not reapply Migration $($Baseline+1)." }

  foreach ($case in @(
    @{ Successful=$Baseline; Unresolved=1; Rollbacks=@($historyRollback) },
    @{ Successful=$Baseline+1; Unresolved=0; Rollbacks=@() },
    @{ Successful=$Baseline; Unresolved=0; Rollbacks=@('unexpected') },
    @{ Successful=$Baseline+2; Unresolved=0; Rollbacks=@($historyRollback) }
  )) {
    try { Get-SalesBatch1Action -Successful $case.Successful -Unresolved $case.Unresolved -RollbackNames $case.Rollbacks -Baseline $Baseline | Out-Null; throw 'Regression failed: invalid migration state was accepted.' }
    catch { if ($_.Exception.Message -notmatch 'unresolved|exactly the permitted|Expected exactly') { throw } }
  }
  Write-Host "PASS: runner control-flow regressions ($Baseline apply, $($Baseline+1) resume, unresolved/rollback/count refusal, apply failure, integration failure and safe retry)."
}

if ($RegressionOnly) { Assert-RunnerRegression $baselineCount; exit 0 }

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -cne $root) { throw 'Run this procedure from the AWfisHub repository root.' }
$migrationDirs = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | Where-Object { $_.Name -match '^\d{14}_.+' } | Sort-Object Name)
if ($migrationDirs.Count -ne $expectedCount -or $migrationDirs[-1].Name -cne $salesMigration) { throw "Expected exactly $expectedCount local migration sources ending in $salesMigration." }
foreach ($migrationDirectory in $migrationDirs) {
  if (-not (Test-Path -LiteralPath (Join-Path $migrationDirectory.FullName 'migration.sql') -PathType Leaf)) { throw "Migration SQL is missing for $($migrationDirectory.Name)." }
}
foreach ($command in @('psql.exe','node.exe')) { if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "Required local command unavailable: $command" } }

function Assert-PrismaEnginesAvailable {
  foreach ($path in @($schemaEngine,$queryEngine,$prismaClientEngine)) {
    if ($path -eq $prismaClientEngine -and -not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required native Prisma engine is missing: $path" }
    $stream = $null
    try { $stream = [IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None) }
    catch { throw "Native Prisma engine is locked by another process: $path. Stop the local app/test process using Prisma, then rerun this command; no database operation has started." }
    finally { if ($stream) { $stream.Dispose() } }
  }
}
Assert-PrismaEnginesAvailable

$environmentNames = @('DATABASE_URL','DIRECT_URL','AWFISHUB_PG_TEST_DATABASE','AWFISHUB_PG_TEST_URL','AWFISHUB_PG_TEST_APP_URL','PGHOST','PGHOSTADDR','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGTARGETSESSIONATTRS','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_QUERY_ENGINE_LIBRARY','PRISMA_ENGINES_CHECKSUM_IGNORED','PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING')
$savedEnvironment = @{}
foreach ($name in $environmentNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }

function Invoke-NativeCapture {
  param([Parameter(Mandatory)][string]$FilePath,[Parameter(Mandatory)][object[]]$ArgumentList)
  $captured = Invoke-LocalPostgresNative -FilePath $FilePath -ArgumentList $ArgumentList
  $output = @(([string]$captured.StdOut -split "`r?`n") + ([string]$captured.StdErr -split "`r?`n"))
  return [pscustomobject]@{ Output=$output; StdOut=[string]$captured.StdOut; StdErr=[string]$captured.StdErr; ExitCode=[int]$captured.ExitCode }
}

function Write-SafeOutput([object[]]$Lines) {
  foreach ($line in $Lines) {
    $safe = [string]$line
    foreach ($secret in @($ownerPassword,$runtimePassword,$ownerSecret,$runtimeSecret)) { if (-not [string]::IsNullOrEmpty($secret)) { $safe = $safe.Replace($secret,'<redacted>') } }
    $safe = [regex]::Replace($safe,'(?i)(postgres(?:ql)?://)[^\s/@]+:[^\s/@]+@','$1<credentials-redacted>@')
    if (-not [string]::IsNullOrWhiteSpace($safe)) { Write-Host $safe }
  }
}

function Write-TempSql([string]$Sql,[string]$Prefix) {
  $path = Join-Path ([IO.Path]::GetTempPath()) ("$Prefix-{0}.sql" -f [guid]::NewGuid().ToString('N'))
  [IO.File]::WriteAllText($path,$Sql,[Text.UTF8Encoding]::new($false))
  return $path
}

function Invoke-LocalJson([string]$Login,[string]$Password,[string]$Query,[string[]]$ExpectedKeys,[string]$Database=$dbName) {
  $path = Write-TempSql $Query 'awfishub-sales45-query'
  try {
    Set-LocalPostgresCredential -Login $Login -Password $Password -Database $Database
    $result = Invoke-NativeCapture 'psql.exe' @('-X','-w','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$Login,'-d',$Database,'-f',$path)
    return ConvertFrom-LocalPostgresJson -Result $result -ExpectedKeys $ExpectedKeys -Context "PostgreSQL query for $Login at local validation target"
  } finally { Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue }
}

function Invoke-LocalSqlFile([string]$Login,[string]$Password,[string]$Path) {
  Set-LocalPostgresCredential -Login $Login -Password $Password -Database $dbName
  $result = Invoke-NativeCapture 'psql.exe' @('-X','-w','-q','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$Login,'-d',$dbName,'-f',$Path)
  if ($result.ExitCode -ne 0) { Write-SafeOutput $result.Output; throw 'Local PostgreSQL SQL-file execution failed.' }
}

function Assert-Identity($State,[string]$Login) {
  if ($State.db -cne $dbName -or $State.user -cne $Login -or $State.sessionUser -cne $Login -or $State.owner -cne $ownerName -or [int]$State.port -ne 5432 -or -not $State.serverLoopback -or -not $State.clientLoopback -or $State.ssl) { throw "Connection identity contract failed for $Login; no migration or integration test may run." }
}

function Get-SourceHash([System.IO.DirectoryInfo]$Directory) {
  [pscustomobject]@{ Name=$Directory.Name; Checksum=(Get-FileHash -LiteralPath (Join-Path $Directory.FullName 'migration.sql') -Algorithm SHA256).Hash.ToLowerInvariant() }
}

function Save-RunnerManifest {
  $json = $runnerManifest | ConvertTo-Json -Depth 8
  [IO.File]::WriteAllText($manifestPath,$json,[Text.UTF8Encoding]::new($false))
}

function Assert-MigrationHistory($State,[int]$ExpectedSuccess,[object[]]$Sources) {
  $rows = @($State.history)
  $successful = @($rows | Where-Object { $_.success -eq $true })
  $rollbacks = @($rows | Where-Object { $_.rolledBack -eq $true })
  if ([int]$State.unresolved -ne 0 -or $successful.Count -ne $ExpectedSuccess) { throw "Expected $ExpectedSuccess successful migrations and zero unresolved; found $($successful.Count) successful and $($State.unresolved) unresolved." }
  if ($rollbacks.Count -ne 1 -or $rollbacks[0].name -cne $historyRollback -or $rollbacks[0].checksum -notmatch '^[0-9a-fA-F]{64}$') { throw 'Migration history does not contain exactly the permitted historical rollback.' }
  $expected = @($Sources | Select-Object -First $ExpectedSuccess)
  foreach ($source in $expected) {
    $hit = @($successful | Where-Object { $_.name -ceq $source.Name })
    if ($hit.Count -ne 1 -or $hit[0].checksum.ToLowerInvariant() -cne $source.Checksum) { throw "Successful migration name/checksum mismatch: $($source.Name)." }
  }
  if ($successful.Count -ne $expected.Count) { throw 'Successful migration history contains an extra or missing migration.' }
  return $successful
}

try {
  Assert-RunnerRegression
  $ownerCredential = Get-Credential -UserName $ownerName -Message 'Existing local migration owner; target is restricted to 127.0.0.1:5432'
  if (-not $ownerCredential -or $ownerCredential.UserName -cne $ownerName) { throw 'Use the existing awfishub_dev migration-owner credential.' }
  $runtimeCredential = Get-Credential -UserName $runtimeName -Message 'Existing restricted runtime; target is the isolated Sales validation database'
  if (-not $runtimeCredential -or $runtimeCredential.UserName -cne $runtimeName) { throw 'Use the existing awfishub_t_app restricted-runtime credential.' }
  $ownerPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  $runtimePointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password)
  $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPointer)
  $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($runtimePointer)
  $ownerSecret = [Uri]::EscapeDataString($ownerPassword); $runtimeSecret = [Uri]::EscapeDataString($runtimePassword)
  $sources = @($migrationDirs | ForEach-Object { Get-SourceHash $_ })

  $maintenanceQuery = @'
SELECT json_build_object(
 'db',current_database(),'user',current_user,'sessionUser',session_user,'port',inet_server_port(),
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false))::text
'@
  $maintenance = Invoke-LocalJson $ownerName $ownerPassword $maintenanceQuery @('db','user','sessionUser','port','serverLoopback','clientLoopback','ssl') 'postgres'
  if ($maintenance.db -cne 'postgres' -or $maintenance.user -cne $ownerName -or $maintenance.sessionUser -cne $ownerName -or [int]$maintenance.port -ne 5432 -or -not $maintenance.serverLoopback -or -not $maintenance.clientLoopback -or $maintenance.ssl) { throw 'Owner credential validation failed against the local postgres maintenance database.' }
  Write-Host 'PASS: secure raw-password authentication as awfishub_dev to 127.0.0.1:5432/postgres.'

  $historyQuery = @'
SELECT json_build_object(
 'db',current_database(),'user',current_user,'sessionUser',session_user,
 'owner',pg_get_userbyid(d.datdba),'port',inet_server_port(),
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false),
 'superuser',r.rolsuper,'createDb',r.rolcreatedb,'createRole',r.rolcreaterole,
 'unresolved',(SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL),
 'history',(SELECT coalesce(json_agg(json_build_object('name',migration_name,'checksum',checksum,'success',finished_at IS NOT NULL AND rolled_back_at IS NULL,'rolledBack',rolled_back_at IS NOT NULL) ORDER BY migration_name,id),'[]'::json) FROM public."_prisma_migrations"))::text
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()
'@
  $historyKeys = @('db','user','sessionUser','owner','port','serverLoopback','clientLoopback','ssl','superuser','createDb','createRole','unresolved','history')
  $state = Invoke-LocalJson $ownerName $ownerPassword $historyQuery $historyKeys
  Assert-Identity $state $ownerName
  if ($state.superuser -or $state.createRole -or -not $state.createDb) { throw 'Migration owner attributes do not match the approved local-owner contract.' }
  $rollbackNames = @(@($state.history) | Where-Object { $_.rolledBack } | ForEach-Object { [string]$_.name })
  $successfulCount = @(@($state.history) | Where-Object { $_.success }).Count
  $action = Get-SalesBatch1Action -Successful $successfulCount -Unresolved ([int]$state.unresolved) -RollbackNames $rollbackNames -Baseline $baselineCount
  $successful = Assert-MigrationHistory $state $(if ($action -eq 'APPLY_AND_TEST') { $baselineCount } else { $expectedCount }) $sources
  Write-Host "PASS: exact local database identity; $($successful.Count) successful source checksums; zero unresolved; permitted Migration 44 rollback."

  $legacySnapshotQuery = @'
SELECT json_build_object(
 'leadCount',(SELECT count(*) FROM public."SalesLead"),
 'leadDigest',(SELECT md5(coalesce(string_agg(jsonb_build_array("id","clientName","contactPerson","phone","email","interestedService","leadSource","interestLevel","estimatedDealValue","currentStage","lostReason","lastInteractionDate","nextFollowupDate","notes","createdAt","updatedAt","assignedToId","collegeId")::text,'' ORDER BY "id"),'')) FROM public."SalesLead"),
 'followupCount',(SELECT count(*) FROM public."SalesFollowup"),
 'followupDigest',(SELECT md5(coalesce(string_agg(jsonb_build_array("id","leadId","conductedById","followupDate","interactionType","summary","outcome","nextFollowupDate","createdAt")::text,'' ORDER BY "id"),'')) FROM public."SalesFollowup"),
 'collegeCount',(SELECT count(*) FROM public."College"),
 'collegeDigest',(SELECT md5(coalesce(string_agg(jsonb_build_array("id","name","code","state","city","address","website","tier","type","status","notes","createdAt","updatedAt")::text,'' ORDER BY "id"),'')) FROM public."College"),
 'collegeContactCount',(SELECT count(*) FROM public."CollegeContact"),
 'collegeContactDigest',(SELECT md5(coalesce(string_agg(jsonb_build_array("id","collegeId","name","designation","department","phone","email","isPrimary","createdAt","updatedAt")::text,'' ORDER BY "id"),'')) FROM public."CollegeContact"),
 'leadStageCounts',(SELECT coalesce(jsonb_object_agg("currentStage",n),'{}'::jsonb) FROM (SELECT "currentStage",count(*) n FROM public."SalesLead" GROUP BY "currentStage") stages))::text
'@
  $snapshotKeys = @('leadCount','leadDigest','followupCount','followupDigest','collegeCount','collegeDigest','collegeContactCount','collegeContactDigest','leadStageCounts')

  $legacySalesQuery = @'
SELECT json_build_object(
 'unlinkedColleges',(SELECT count(*) FROM public."College" WHERE "salesAccountId" IS NULL),
 'legacyCommercialValues',(SELECT count(*) FROM public."SalesLead" WHERE "pillar" IS NOT NULL OR "estimatedDealAmount" IS NOT NULL OR "currency" IS NOT NULL),
 'stageBaselines',(SELECT count(*) FROM public."SalesLeadStageHistory" WHERE "fromStage" IS NULL AND "actorId" IS NULL AND "reason"='Legacy stage baseline; prior transition history is unavailable.'))::text
'@
  $legacySalesKeys = @('unlinkedColleges','legacyCommercialValues','stageBaselines')

  $ownerPreflight = @'
SELECT json_build_object(
 'employeeTable',to_regclass('public."Employee"') IS NOT NULL,
 'departmentTable',to_regclass('public."Department"') IS NOT NULL,
 'requiredEmployeeColumns',(SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='Employee' AND column_name IN ('id','employeeId','name','email','designation','role','status','isDemo','identityVerifiedAt','updatedAt')),
 'roleCount',(SELECT count(*) FROM public."Role" WHERE "code" IN ('FOUNDER','SALES_DIRECTOR','SALES_EMPLOYEE') AND "isActive"),
 'appRole',to_regrole('awfishub_app') IS NOT NULL,
 'salesLeadTable',to_regclass('public."SalesLead"') IS NOT NULL,
 'followupTable',to_regclass('public."SalesFollowup"') IS NOT NULL,
 'collegeTable',to_regclass('public."College"') IS NOT NULL,
 'collegeContactTable',to_regclass('public."CollegeContact"') IS NOT NULL)::text
'@
  $ownerPreflightKeys = @('employeeTable','departmentTable','requiredEmployeeColumns','roleCount','appRole','salesLeadTable','followupTable','collegeTable','collegeContactTable')
  $ownerReady = Invoke-LocalJson $ownerName $ownerPassword $ownerPreflight $ownerPreflightKeys
  if (-not $ownerReady.employeeTable -or -not $ownerReady.departmentTable -or [int]$ownerReady.requiredEmployeeColumns -ne 10 -or [int]$ownerReady.roleCount -ne 3 -or -not $ownerReady.appRole -or -not $ownerReady.salesLeadTable -or -not $ownerReady.followupTable -or -not $ownerReady.collegeTable -or -not $ownerReady.collegeContactTable) { throw 'Required schema, role or employee-fixture prerequisites are missing.' }

  $runtimeQuery = @'
SELECT json_build_object(
 'db',current_database(),'user',current_user,'sessionUser',session_user,'owner',pg_get_userbyid(d.datdba),'port',inet_server_port(),
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false),
 'superuser',r.rolsuper,'createDb',r.rolcreatedb,'createRole',r.rolcreaterole,'replication',r.rolreplication,'bypassRls',r.rolbypassrls,
 'appMember',pg_has_role(r.oid,to_regrole('awfishub_app'),'MEMBER'),
 'operatorMember',pg_has_role(r.oid,to_regrole('awfishub_operator'),'MEMBER'),
 'systemMember',pg_has_role(r.oid,to_regrole('awfishub_rbac_system'),'MEMBER'),
 'membershipCount',(SELECT count(*) FROM pg_auth_members WHERE member=r.oid))::text
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()
'@
  $runtimeKeys = @('db','user','sessionUser','owner','port','serverLoopback','clientLoopback','ssl','superuser','createDb','createRole','replication','bypassRls','appMember','operatorMember','systemMember','membershipCount')
  $runtimeState = Invoke-LocalJson $runtimeName $runtimePassword $runtimeQuery $runtimeKeys
  Assert-Identity $runtimeState $runtimeName
  if ($runtimeState.superuser -or $runtimeState.createDb -or $runtimeState.createRole -or $runtimeState.replication -or $runtimeState.bypassRls -or -not $runtimeState.appMember -or $runtimeState.operatorMember -or $runtimeState.systemMember -or [int]$runtimeState.membershipCount -ne 1) { throw 'Restricted runtime role attributes or membership differ from the approved local contract.' }
  Write-Host 'PASS: awfishub_t_app is non-superuser, does not bypass RLS and is a member only of awfishub_app.'

  $legacySnapshot = Invoke-LocalJson $ownerName $ownerPassword $legacySnapshotQuery $snapshotKeys
  $salesMigrationChecksum = ($sources | Where-Object { $_.Name -ceq $salesMigration } | Select-Object -First 1).Checksum
  if ($action -eq 'APPLY_AND_TEST') {
    $runnerManifest = [pscustomobject]@{ Database=$dbName; Migration=$salesMigration; Checksum=$salesMigrationChecksum; Status='Applying'; LegacySnapshot=$legacySnapshot }
    Save-RunnerManifest
  } elseif (Test-Path -LiteralPath $manifestPath -PathType Leaf) {
    try { $runnerManifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json -ErrorAction Stop } catch { throw 'Existing local resume manifest is invalid; inspect it before continuing.' }
    if ($runnerManifest.Database -cne $dbName -or $runnerManifest.Migration -cne $salesMigration -or $runnerManifest.Checksum -cne $salesMigrationChecksum) { throw 'Resume manifest target or Migration 45 checksum differs; refusing to continue.' }
  } else {
    $runnerManifest = [pscustomobject]@{ Database=$dbName; Migration=$salesMigration; Checksum=$salesMigrationChecksum; Status='ExternalApplied'; LegacySnapshot=$legacySnapshot }
    Save-RunnerManifest
  }
  $migrationPath = Join-Path 'prisma/migrations' "$salesMigration/migration.sql"
  $migrationSql = Get-Content -Raw -LiteralPath $migrationPath
  if ($migrationSql -match '(?i)awfishub_t_app|awfishub_runtime') { throw 'Migration source contains a local or hosted restricted-runtime login.' }
  if ($migrationSql -match '(?i)awfishub_t_app|awfishub_runtime') { throw 'Migration source contains a local or hosted restricted-runtime login.' }
  if ($Batch3) {
    if ($migrationSql -notmatch '(?i)numeric\s*\(19\s*,\s*4\)' -or $migrationSql -notmatch 'CREATE POLICY awfishub_app_all' -or $migrationSql -notmatch 'SalesCommercialTarget' -or $migrationSql -notmatch 'UNIQUE \("employeeId","periodYear","periodMonth","pillar","currency"\)') { throw 'Batch 3 migration target precision, period uniqueness or runtime policy assertions are not as reviewed.' }
  } elseif ($Batch2) {
    if ($migrationSql -notmatch '(?i)numeric\s*\(19\s*,\s*4\)' -or $migrationSql -notmatch 'CREATE POLICY awfishub_app_all' -or $migrationSql -notmatch 'sales_quote_immutable_guard' -or $migrationSql -notmatch 'GRANT SELECT,INSERT ON public\."SalesDealClosure" TO awfishub_app') { throw 'Batch 2 migration portability, Decimal, RLS or append-only closure assertions are not as reviewed.' }
  } elseif ($migrationSql -notmatch '(?i)numeric\s*\(19\s*,\s*4\)' -or $migrationSql -notmatch 'CREATE TEMP TABLE' -or $migrationSql -notmatch 'REVOKE ALL ON public\."SalesLeadStageHistory" FROM awfishub_app') { throw 'Migration source portability, explicit legacy mapping, Decimal or append-only grants are not as reviewed.' }

  $ownerUrl = New-LocalPostgresUrl -Login $ownerName -Password $ownerPassword -Database $dbName
  $runtimeUrl = New-LocalPostgresUrl -Login $runtimeName -Password $runtimePassword -Database $dbName
  $env:DATABASE_URL=$ownerUrl; $env:DIRECT_URL=$ownerUrl
  $env:AWFISHUB_PG_TEST_DATABASE=$dbName; $env:AWFISHUB_PG_TEST_URL=$ownerUrl; $env:AWFISHUB_PG_TEST_APP_URL=$runtimeUrl
  Assert-PrismaEnginesAvailable
  $env:PRISMA_SCHEMA_ENGINE_BINARY=$schemaEngine
  $env:PRISMA_QUERY_ENGINE_LIBRARY=$queryEngine
  $env:PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING='1'

  Write-Host 'START: normal Prisma Client generation with the native query engine.'
  $generate = Invoke-NativeCapture 'node.exe' @('node_modules/prisma/build/index.js','generate','--schema','prisma/schema.prisma')
  if ($generate.ExitCode -ne 0) { Write-SafeOutput $generate.Output; throw "Native Prisma Client generation failed (exit $($generate.ExitCode))." }
  Write-SafeOutput $generate.Output
  if (-not (Test-Path -LiteralPath 'node_modules/.prisma/client/query_engine-windows.dll.node')) { throw 'Native Prisma query engine is missing after generation.' }

  $dryRun = {
    $lines = @(Get-Content -LiteralPath $migrationPath)
    if ($lines.Count -lt 3 -or $lines[0].Trim() -cne 'BEGIN;' -or $lines[-1].Trim() -cne 'COMMIT;') { throw "Migration $expectedCount must have one outer BEGIN/COMMIT envelope before dry-run." }
    $body = [string]::Join([Environment]::NewLine,@($lines | Select-Object -Skip 1 -First ($lines.Count - 2)))
    if ($body -match '(?m)^BEGIN;\s*$|(?m)^COMMIT;\s*$') { throw 'Migration contains nested transaction boundaries and cannot be safely dry-run.' }
  if ($Batch3) { $guard = @'
DO $sales$ BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='SalesCommercialTarget' AND relrowsecurity) <> 1 THEN RAISE EXCEPTION 'Batch 3 target RLS is incomplete'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public."SalesCommercialTarget"'::regclass AND contype='u' AND pg_get_constraintdef(oid) LIKE '%employeeId%periodYear%periodMonth%pillar%currency%') THEN RAISE EXCEPTION 'target scope uniqueness is missing'; END IF;
 IF has_table_privilege('awfishub_app','public."SalesCommercialTarget"','DELETE') THEN RAISE EXCEPTION 'commercial targets may not be deleted through runtime'; END IF;
 IF (SELECT count(*) FROM public."SalesCommercialTarget" WHERE "targetValue"<0 OR "currency" !~ '^[A-Z]{3}$') <> 0 THEN RAISE EXCEPTION 'target value or currency constraint failed'; END IF;
END $sales$;
'@
  } elseif ($Batch2) { $guard = @'
DO $sales$ BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage') AND relrowsecurity) <> 6 THEN RAISE EXCEPTION 'Batch 2 RLS is incomplete'; END IF;
 IF has_table_privilege('awfishub_app','public."SalesFollowupEvent"','UPDATE') OR has_table_privilege('awfishub_app','public."SalesFollowupEvent"','DELETE') THEN RAISE EXCEPTION 'activity event history must be append-only'; END IF;
 IF has_table_privilege('awfishub_app','public."SalesDealClosure"','UPDATE') OR has_table_privilege('awfishub_app','public."SalesDealClosure"','DELETE') THEN RAISE EXCEPTION 'deal closure history must be append-only'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public."SalesQuoteVersion"'::regclass AND tgname='SalesQuoteVersion_immutable') OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public."SalesQuoteLineItem"'::regclass AND tgname='SalesQuoteLineItem_immutable') THEN RAISE EXCEPTION 'quotation immutability triggers are missing'; END IF;
END $sales$;
'@
  } else { $guard = @'
DO $sales$ BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory') AND c.relrowsecurity) <> 4 THEN RAISE EXCEPTION 'Sales RLS is incomplete'; END IF;
 IF has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','UPDATE') OR has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','DELETE') THEN RAISE EXCEPTION 'stage history must be append-only'; END IF;
 IF (SELECT count(*) FROM public."College" WHERE "salesAccountId" IS NULL) <> 0 THEN RAISE EXCEPTION 'a College lacks its exact SalesAccount link'; END IF;
 IF (SELECT count(*) FROM public."SalesContact" WHERE "collegeContactId" IS NOT NULL) <> (SELECT count(*) FROM public."CollegeContact") THEN RAISE EXCEPTION 'CollegeContact bridge is incomplete'; END IF;
 IF (SELECT count(*) FROM public."SalesLead" WHERE "pillar" IS NOT NULL OR "estimatedDealAmount" IS NOT NULL OR "currency" IS NOT NULL) <> 0 THEN RAISE EXCEPTION 'unknown legacy commercial values were invented'; END IF;
 IF (SELECT count(*) FROM public."SalesLeadStageHistory" WHERE "reason"='Legacy stage baseline; prior transition history is unavailable.') <> (SELECT count(*) FROM public."SalesLead") THEN RAISE EXCEPTION 'legacy stage baseline is incomplete'; END IF;
END $sales$;
'@
  }
    $script:tempSql = Write-TempSql ("BEGIN;`n$body`n$guard`nROLLBACK;`n") 'awfishub-sales45-dryrun'
    Invoke-LocalSqlFile $ownerName $ownerPassword $script:tempSql
    Write-Host "PASS: Migration $expectedCount and migration-specific RLS/integrity assertions ran inside a rolled-back transaction."
  }

  $apply = {
    Write-Host "START: apply Migration $expectedCount to the exact $baselineCount-migration isolated local database."
    $result = Invoke-NativeCapture 'node.exe' @('node_modules/prisma/build/index.js','migrate','deploy','--schema','prisma/schema.prisma')
    if ($result.ExitCode -ne 0) { Write-SafeOutput $result.Output; throw "Migration deploy failed (exit $($result.ExitCode)). If history is unresolved, stop for manual inspection; do not rerun blindly." }
    Write-SafeOutput $result.Output
    $script:runnerManifest.Status = 'AppliedPendingVerify'
    Save-RunnerManifest
  }

  $verifyPost = {
    $after = Invoke-LocalJson $ownerName $ownerPassword $historyQuery $historyKeys
    Assert-Identity $after $ownerName
    $null = Assert-MigrationHistory $after $expectedCount $sources
    $afterSnapshot = Invoke-LocalJson $ownerName $ownerPassword $legacySnapshotQuery $snapshotKeys
    foreach ($key in @('leadCount','leadDigest','followupCount','followupDigest','collegeCount','collegeDigest','collegeContactCount','collegeContactDigest')) {
      if ([string]$afterSnapshot.$key -cne [string]$legacySnapshot.$key) { throw "Migration 45 changed legacy data: $key." }
    }
    if (($afterSnapshot.leadStageCounts | ConvertTo-Json -Compress) -cne ($legacySnapshot.leadStageCounts | ConvertTo-Json -Compress)) { throw 'Migration 45 changed legacy stage meanings.' }
    $salesState = Invoke-LocalJson $ownerName $ownerPassword $legacySalesQuery $legacySalesKeys
    if ([int]$salesState.unlinkedColleges -ne 0 -or [int]$salesState.legacyCommercialValues -ne 0 -or [int]$salesState.stageBaselines -ne [int]$legacySnapshot.leadCount) { throw 'Legacy College linkage, unknown amount/currency/pillar, or stage-baseline validation failed.' }
    $script:runnerManifest.Status = 'Verified'
    Save-RunnerManifest
    Write-Host "PASS: Migration $expectedCount history and pre-existing Sales data verified."
  }

  $verifyResume = {
    $after = Invoke-LocalJson $ownerName $ownerPassword $historyQuery $historyKeys
    Assert-Identity $after $ownerName
    $null = Assert-MigrationHistory $after $expectedCount $sources
    $afterSnapshot = Invoke-LocalJson $ownerName $ownerPassword $legacySnapshotQuery $snapshotKeys
    foreach ($key in @('leadCount','leadDigest','followupCount','followupDigest','collegeCount','collegeDigest','collegeContactCount','collegeContactDigest')) {
      if ([string]$afterSnapshot.$key -cne [string]$script:runnerManifest.LegacySnapshot.$key) { throw "Migration 45 recovery detected a legacy data difference: $key. Do not continue to integration." }
    }
    if (($afterSnapshot.leadStageCounts | ConvertTo-Json -Compress) -cne ($script:runnerManifest.LegacySnapshot.leadStageCounts | ConvertTo-Json -Compress)) { throw 'Migration 45 recovery detected changed legacy stage meanings.' }
    $salesState = Invoke-LocalJson $ownerName $ownerPassword $legacySalesQuery $legacySalesKeys
    if ([int]$salesState.unlinkedColleges -ne 0 -or [int]$salesState.legacyCommercialValues -ne 0 -or [int]$salesState.stageBaselines -ne [int]$script:runnerManifest.LegacySnapshot.leadCount) { throw 'Migration 45 schema/data readiness check failed during test-only resume; no migration was reapplied.' }
    $script:runnerManifest.Status = 'Verified'
    Save-RunnerManifest
    Write-Host "PASS: Migration $expectedCount is already applied and exact; continuing with integration only."
  }

  $integration = {
    if ($Batch3) { $runtimeTableGuard = @'
SELECT json_build_object(
 'appRole',to_regrole('awfishub_app') IS NOT NULL,
 'rlsTables',(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='SalesCommercialTarget' AND relrowsecurity),
 'select',has_table_privilege(current_user,'public."SalesCommercialTarget"','SELECT'),'insert',has_table_privilege(current_user,'public."SalesCommercialTarget"','INSERT'),
 'update',has_table_privilege(current_user,'public."SalesCommercialTarget"','UPDATE'),'delete',has_table_privilege(current_user,'public."SalesCommercialTarget"','DELETE'),
 'policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='SalesCommercialTarget'))::text
'@
    } elseif ($Batch2) { $runtimeTableGuard = @'
SELECT json_build_object(
 'appRole',to_regrole('awfishub_app') IS NOT NULL,
 'rlsTables',(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage') AND relrowsecurity),
 'activityUpdate',has_table_privilege(current_user,'public."SalesFollowupEvent"','UPDATE'),'activityDelete',has_table_privilege(current_user,'public."SalesFollowupEvent"','DELETE'),
 'closureUpdate',has_table_privilege(current_user,'public."SalesDealClosure"','UPDATE'),'closureDelete',has_table_privilege(current_user,'public."SalesDealClosure"','DELETE'),
 'policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage')),
 'quoteTrigger',(SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public."SalesQuoteVersion"'::regclass,'public."SalesQuoteLineItem"'::regclass) AND tgname IN ('SalesQuoteVersion_immutable','SalesQuoteLineItem_immutable') AND NOT tgisinternal))::text
'@
    } else { $runtimeTableGuard = @'
SELECT json_build_object(
 'appRole',to_regrole('awfishub_app') IS NOT NULL,
 'rlsTables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory') AND c.relrowsecurity),
 'historyUpdate',has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','UPDATE'),
 'historyDelete',has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','DELETE'),
 'runtimeHistoryUpdate',has_table_privilege(current_user,'public."SalesLeadStageHistory"','UPDATE'),
 'runtimeHistoryDelete',has_table_privilege(current_user,'public."SalesLeadStageHistory"','DELETE'),
 'historySelect',has_table_privilege(current_user,'public."SalesLeadStageHistory"','SELECT'),
 'historyInsert',has_table_privilege(current_user,'public."SalesLeadStageHistory"','INSERT'),
 'policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory')))::text
'@
    }
    $runtimeTableKeys = @('appRole','rlsTables','historyUpdate','historyDelete','runtimeHistoryUpdate','runtimeHistoryDelete','historySelect','historyInsert','policies')
    if ($Batch3) { $runtimeTableKeys=@('appRole','rlsTables','select','insert','update','delete','policies') }
    elseif ($Batch2) { $runtimeTableKeys=@('appRole','rlsTables','activityUpdate','activityDelete','closureUpdate','closureDelete','policies','quoteTrigger') }
    $runtimeTables = Invoke-LocalJson $runtimeName $runtimePassword $runtimeTableGuard $runtimeTableKeys
    if ($Batch3) { if (-not $runtimeTables.appRole -or [int]$runtimeTables.rlsTables -ne 1 -or -not $runtimeTables.select -or -not $runtimeTables.insert -or -not $runtimeTables.update -or $runtimeTables.delete -or [int]$runtimeTables.policies -lt 1) { throw 'Batch 3 runtime RLS and target grants are invalid.' } }
    elseif ($Batch2) { if (-not $runtimeTables.appRole -or [int]$runtimeTables.rlsTables -ne 6 -or $runtimeTables.activityUpdate -or $runtimeTables.activityDelete -or $runtimeTables.closureUpdate -or $runtimeTables.closureDelete -or [int]$runtimeTables.policies -lt 6 -or [int]$runtimeTables.quoteTrigger -ne 2) { throw 'Batch 2 runtime RLS, immutable quotation triggers or append-only grants are invalid.' } }
    elseif (-not $runtimeTables.appRole -or [int]$runtimeTables.rlsTables -ne 4 -or $runtimeTables.historyUpdate -or $runtimeTables.historyDelete -or $runtimeTables.runtimeHistoryUpdate -or $runtimeTables.runtimeHistoryDelete -or -not $runtimeTables.historySelect -or -not $runtimeTables.historyInsert -or [int]$runtimeTables.policies -lt 5) { throw 'Restricted runtime RLS or append-only history privileges are invalid.' }
    $fixtures = @'
SELECT json_build_object(
 'employeeTable',to_regclass('public."Employee"') IS NOT NULL,
 'departmentTable',to_regclass('public."Department"') IS NOT NULL,
 'roleCount',(SELECT count(*) FROM public."Role" WHERE "code" IN ('FOUNDER','SALES_DIRECTOR','SALES_EMPLOYEE') AND "isActive"),
 'employeeInsertTrigger',(SELECT count(*) FROM pg_trigger WHERE tgrelid='public."Employee"'::regclass AND NOT tgisinternal AND tgenabled<>'D'),
 'employeeRoleTrigger',(SELECT count(*) FROM pg_trigger WHERE tgrelid='public."EmployeeRole"'::regclass AND NOT tgisinternal AND tgenabled<>'D'))::text
'@
    $fixtureKeys = @('employeeTable','departmentTable','roleCount','employeeInsertTrigger','employeeRoleTrigger')
    $fixtureState = Invoke-LocalJson $ownerName $ownerPassword $fixtures $fixtureKeys
    if (-not $fixtureState.employeeTable -or -not $fixtureState.departmentTable -or [int]$fixtureState.roleCount -ne 3 -or [int]$fixtureState.employeeInsertTrigger -lt 1 -or [int]$fixtureState.employeeRoleTrigger -lt 2) { throw 'Employee/Department/role fixture schema, role codes or authorization triggers are not ready.' }
    Write-Host 'START: database integration suite with awfishub_t_app as the application/RLS actor.'
    if ($Batch3) {
      $typecheck=Invoke-NativeCapture 'node.exe' @('node_modules/typescript/bin/tsc','--noEmit','--pretty','false')
      Write-SafeOutput $typecheck.Output
      if ($typecheck.ExitCode -ne 0) { throw "Focused TypeScript validation failed (exit $($typecheck.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
      $lint=Invoke-NativeCapture 'node.exe' @('node_modules/eslint/bin/eslint.js','src/lib/ops/sales-batch3.ts','src/lib/ops/sales-batch3.test.ts','src/lib/ops/sales-batch3.pg.test.ts','src/app/api/sales/targets/route.ts','src/app/api/sales/analytics/route.ts','src/app/api/sales/acceptance/route.ts','src/components/sales/SalesBatch3Workspace.tsx','src/app/sales/targets/page.tsx','src/app/sales/analytics/page.tsx','src/app/sales/acceptance/page.tsx')
      Write-SafeOutput $lint.Output
      if ($lint.ExitCode -ne 0) { throw "Focused ESLint validation failed (exit $($lint.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
      $unit=Invoke-NativeCapture 'node.exe' @('--import','tsx','--test','--test-concurrency=1','src/lib/ops/sales-batch3.test.ts')
      Write-SafeOutput $unit.Output
      if ($unit.ExitCode -ne 0) { throw "Sales Batch 3 unit/authorization tests failed (exit $($unit.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
    } elseif ($Batch2) {
      $typecheck=Invoke-NativeCapture 'node.exe' @('node_modules/typescript/bin/tsc','--noEmit','--pretty','false')
      Write-SafeOutput $typecheck.Output
      if ($typecheck.ExitCode -ne 0) { throw "Focused TypeScript validation failed (exit $($typecheck.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
      $lint=Invoke-NativeCapture 'node.exe' @('node_modules/eslint/bin/eslint.js','src/lib/ops/sales-commercial.ts','src/lib/ops/sales-batch2.test.ts','src/lib/ops/sales-batch2.pg.test.ts','src/app/api/sales/activities/route.ts','src/app/api/sales/activities/[id]/route.ts','src/app/api/sales/leads/[id]/proposal/route.ts','src/app/api/sales/leads/[id]/closure/route.ts','src/app/api/sales/leads/[id]/handover/route.ts','src/components/sales/SalesActivitiesWorkspace.tsx','src/components/sales/SalesProposalsWorkspace.tsx','src/components/sales/SalesHandoverWorkspace.tsx')
      Write-SafeOutput $lint.Output
      if ($lint.ExitCode -ne 0) { throw "Focused ESLint validation failed (exit $($lint.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
      $unit=Invoke-NativeCapture 'node.exe' @('--import','tsx','--test','--test-concurrency=1','src/lib/ops/sales-batch2.test.ts')
      Write-SafeOutput $unit.Output
      if ($unit.ExitCode -ne 0) { throw "Sales Batch 2 unit/authorization tests failed (exit $($unit.ExitCode)). Migration $expectedCount remains applied; rerun resumes at validation only." }
    }
    $pgSuite = if ($Batch3) { 'src/lib/ops/sales-batch3.pg.test.ts' } elseif ($Batch2) { 'src/lib/ops/sales-batch2.pg.test.ts' } else { 'src/lib/ops/sales-batch1.pg.test.ts' }
    $result = Invoke-NativeCapture 'node.exe' @('--import','tsx','--test','--test-concurrency=1',$pgSuite)
    Write-SafeOutput $result.Output
    if ($result.ExitCode -ne 0) { throw "Sales PostgreSQL suite failed (exit $($result.ExitCode)); cleanup assertions run in the test after-hook. Migration $expectedCount remains applied; rerun resumes at integration only." }
    if (($result.Output -join "`n") -notmatch 'PASS: all synthetic fixture rows removed') { throw "Integration output did not prove synthetic fixture cleanup; Migration $expectedCount remains applied and is not reapplied on rerun." }
    if ($Batch3) { Write-Host 'PASS: commercial target read-after-write, Decimal attainment, employee assignment isolation, Director/Founder organization-wide analytics and exact fixture cleanup.' }
    elseif ($Batch2) { Write-Host 'PASS: activity read-after-write/rescheduling, quote Decimal totals/immutability, assignment isolation, authorized close/reopen, handover idempotency and exact fixture cleanup.' }
    else { Write-Host 'PASS: read-after-write, account/College linkage, assignment isolation, stage transitions, Founder oversight and fixture cleanup.' }
  }

  $null = Invoke-SalesBatch1Workflow -Successful $successful.Count -Unresolved ([int]$state.unresolved) -RollbackNames $rollbackNames -DryRun $dryRun -Apply $apply -VerifyAfterApply $verifyPost -VerifyAlreadyApplied $verifyResume -Integration $integration -Baseline $baselineCount
} catch {
  Write-Error $_.Exception.Message
  exit 1
} finally {
  foreach ($name in $environmentNames) { try { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],'Process') } catch { } }
  if ($tempSql) { $resolved=[IO.Path]::GetFullPath($tempSql); $tempRoot=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()); if ($resolved.StartsWith($tempRoot,[StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolved -PathType Leaf)) { Remove-Item -LiteralPath $resolved -Force -ErrorAction SilentlyContinue } }
  if ($ownerPointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPointer) } catch { } }
  if ($runtimePointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($runtimePointer) } catch { } }
  if ($ownerCredential -and $ownerCredential.Password) { try { $ownerCredential.Password.Dispose() } catch { } }
  if ($runtimeCredential -and $runtimeCredential.Password) { try { $runtimeCredential.Password.Dispose() } catch { } }
  $ownerPassword=$null; $runtimePassword=$null; $ownerSecret=$null; $runtimeSecret=$null; $ownerUrl=$null; $runtimeUrl=$null
}
