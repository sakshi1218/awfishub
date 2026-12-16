$ErrorActionPreference = 'Stop'
$path = Join-Path $PSScriptRoot 'validate-counselor-batch1-local.ps1'
$tokens = $null; $errors = $null
$null = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $path), [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw "PowerShell parser reported $($errors.Count) error(s)." }
$integrationTestPath = Join-Path $PSScriptRoot '..\..\src\lib\counselor-inquiries.pg.test.ts'
$batch2IntegrationTestPath = Join-Path $PSScriptRoot '..\..\src\lib\counselor-batch2.pg.test.ts'
$analyticsIntegrationTestPath = Join-Path $PSScriptRoot '..\..\src\lib\counselor-analytics.pg.test.ts'
$source = (Get-Content -Raw -LiteralPath $path) + (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'counselor-verification-output.psm1')) + (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'counselor-batch1-fixtures.ts')) + (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\..\prisma\migrations\20261224100000_counselor_batch2_operations\migration.sql')) + (Get-Content -Raw -LiteralPath $integrationTestPath) + (Get-Content -Raw -LiteralPath $batch2IntegrationTestPath) + (Get-Content -Raw -LiteralPath $analyticsIntegrationTestPath)
function Assert-Contains([string]$Name,[string]$Text) { if(-not $script:source.Contains($Text)) { throw "FAIL: $Name" }; Write-Host "PASS: $Name" }
Assert-Contains 'mutually exclusive explicit modes and automatic history selection' 'if ($modeCount -gt 1)'
Assert-Contains 'legacy Batch 1 deployment fails closed with pending Batch 2 source' "Assert-History 42 `$false; throw 'Batch 1 deployment path is disabled"
Assert-Contains 'automatic 43-migration integration selection' "Assert-History 43 `$true; `$selected='IntegrationOnly'"
Assert-Contains 'Batch 2 has dedicated apply and integration-only modes' '[switch]$Batch2ApplyAndTest'
Assert-Contains 'failed Batch 2 migration has a dedicated guarded recovery mode' '[switch]$Batch2RecoverAndTest'
Assert-Contains 'recovery requires one zero-step failed migration and intact 43 migration baseline' 'one unfinished zero-step Migration 44 attempt'
Assert-Contains 'recovery strictly checks all 43 successful migration checksums' 'Pre-Migration 44 checksum mismatch'
Assert-Contains 'recovery allows checksum difference only for failed migration 44' 'Expected failed Migration 44 checksum to differ from the corrected source checksum.'
Assert-Contains 'recovery records original failed checksum and corrected source checksum separately' '$failedChecksum=[string]$attempts[0].checksum; $correctedChecksum=[string]$migration44Source[0].Checksum'
Assert-Contains 'recovery fails if Migration 44 was ever successful' '$successful.Count -ne 43'
Assert-Contains 'unexpected unresolved or failed migrations are rejected' '$attempts.Count -ne 1'
Assert-Contains 'recovery requires exactly one unresolved row' '[int]$state.unresolved -ne 1'
Assert-Contains 'partial tables functions indexes policies triggers and catalog changes are rejected' 'state.triggers -ne 0 -or [int]$state.batch2Permissions -ne 0 -or $state.conversionFunctionChanged'
Assert-Contains 'recovery checks all partial schema, policy, trigger, index and permission artifacts' 'Migration 44 partial objects, catalog changes, or function replacement remain'
Assert-Contains 'recovery transactionally runs corrected SQL then rolls it back' 'Test-Batch2MigrationRollback; Assert-FailedBatch2RecoveryState'
Assert-Contains 'rollback SQL preserves original source and replaces only terminal commit' '$dryRun=[regex]::Replace($sql,''(?m)^COMMIT;\s*$'',''ROLLBACK;'')'
Assert-Contains 'session guard SQL double quote is closed before comparison operator' 'NEW."status"<>''SCHEDULED'''
Assert-Contains 'session update SQL double quote is closed before comparison operator' 'OLD."status"<>''SCHEDULED'''
Assert-Contains 'follow-up guard SQL double quote is closed before comparison operator' 'NEW."status"<>''PENDING'''
Assert-Contains 'Prisma resolves only Migration 44 failed attempt as rolled back' "migrate','resolve','--rolled-back',`$batch2MigrationName"
Assert-Contains 'recovery verifies rollback history before deployment' 'Assert-History 43 $true $true'
Assert-Contains 'recovery expects 44 successful migrations after deployment' 'Assert-History 44 $true ('
Assert-Contains 'post-recovery assertion allows only migration 44 rollback' "Assert-History 44 `$true (`$mode -eq 'Batch2RecoverAndTest'); Assert-CounselorSchema"
Assert-Contains 'Batch 2 and analytics integration accept only the historical Migration 44 rollback' "elseif(`$mode -in @('Batch2IntegrationOnly','AnalyticsIntegrationOnly')) { Assert-History 44 `$true `$true; Assert-CounselorSchema; Assert-Batch2Schema }"
Assert-Contains 'Batch2IntegrationOnly remains integration-only and provisions isolated fixtures' "if(`$mode -eq 'Batch2IntegrationOnly') { Invoke-IntegrationTwice 'src/lib/counselor-batch2.pg.test.ts' 'counselor-b2'; return }"
Assert-Contains 'analytics integration has a focused existing-database-only mode' '[switch]$AnalyticsIntegrationOnly'
Assert-Contains 'analytics integration requires the 44-migration verified schema' "elseif(`$mode -in @('Batch2IntegrationOnly','AnalyticsIntegrationOnly')) { Assert-History 44 `$true `$true; Assert-CounselorSchema; Assert-Batch2Schema }"
Assert-Contains 'analytics integration provisions and cleans one run-scoped fixture set' "if(`$mode -eq 'AnalyticsIntegrationOnly') { Invoke-IntegrationTwice 'src/lib/counselor-analytics.pg.test.ts' 'counselor-b2' 1; return }"
Assert-Contains 'analytics integration covers Founder and Counselor real database metrics' 'Founder org scope, filters and CSV export'
Assert-Contains 'analytics integration rolls all synthetic records back' 'throw new Rollback()'
Assert-Contains 'Batch 2 migration follows the 43-migration baseline' "Assert-History 43 `$true; Assert-CounselorSchema"
Assert-Contains 'Batch 2 integration mode never invokes migration deploy' "if(`$mode -eq 'Batch2IntegrationOnly') { Invoke-IntegrationTwice 'src/lib/counselor-batch2.pg.test.ts' 'counselor-b2'; return }"
Assert-Contains 'Batch 2 tests migration history and checksum runner prerequisites' "migration_name='20261224100000_counselor_batch2_operations'"
Assert-Contains 'Batch 2 exercises restricted runtime session, follow-up, review, conversion and revocation' 'performAdmissionConversion(tx,admission.id,founderId!)'
Assert-Contains 'integration requires exactly 43 successful migrations' "Number(identity[0]?.migrations), 43"
Assert-Contains 'integration explicitly requires corrective migration 43' "migration_name='20261223110000_counselor_actor_helper_execute' AND finished_at IS NOT NULL AND rolled_back_at IS NULL"
Assert-Contains 'PowerShell error preference restoration' '$ErrorActionPreference = $previousPreference'
Assert-Contains 'separate native stdout and stderr capture' 'RedirectStandardError = $true'
Assert-Contains 'native exit code captured' '[int]$process.ExitCode'
Assert-Contains 'machine-readable psql output flags' "@('-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1'"
Assert-Contains 'verification parser requires an exact key set' '$actualKeys.Count -ne $requiredKeys.Count'
Assert-Contains 'backup identity query returns structured JSON' "json_build_object('db',current_database(),'user',current_user,'sessionUser',session_user,'owner'"
Assert-Contains 'migration 43 is the forward helper ACL repair' "'20261223110000_counselor_actor_helper_execute'"
if($source.Contains('APPLY-COUNSELOR-ACTOR-HELPER-LOCAL') -or $source.Contains('Type APPLY-COUNSELOR')) { throw 'FAIL: redundant typed approval prompt remains after explicit operator authorization' }; Write-Host 'PASS: no repeated approval prompt after explicit authorization.'
Assert-Contains 'postgres password uses a secure prompt' "Get-Credential -UserName 'postgres'"
Assert-Contains 'backup admin privileges verified before dump' 'Assert-BackupAuthority'
Assert-Contains 'backup privileged role is constrained to postgres' "'--username=postgres'"
Assert-Contains 'EmployeeDocument definition included in archive' "'TABLE public EmployeeDocument'"
Assert-Contains 'EmployeeDocument rows included in archive' "'TABLE DATA public EmployeeDocument'"
Assert-Contains 'owner restored before Prisma migration deploy' 'Set-CounselorPgCredential -Login $ownerName -Password $ownerPassword -Database $dbName'
Assert-Contains 'restricted runtime selected for integrations' 'Set-CounselorPgCredential -Login $runtimeName -Password $runtimePassword -Database $dbName'
Assert-Contains 'backup-only postgres identity selected through allowlisted credential switch' "Set-CounselorPgCredential -Login 'postgres' -Password `$backupPassword -Database `$dbName"
if($source.Contains('--enable-row-security') -or $source.Contains('SET FORCE ROW LEVEL SECURITY') -or $source.Contains('GRANT SELECT ON')) { throw 'FAIL: backup fix must not weaken RLS or grant additional privileges' }; Write-Host 'PASS: no RLS bypass flags, policy changes, or grants added.'
Assert-Contains 'environment restoration' "SetEnvironmentVariable(`$name,`$saved[`$name],'Process')"
Assert-Contains 'exact pre-migration count' 'Assert-History 42 $false'
Assert-Contains 'exact post-migration Batch 1 count' 'Assert-History 43 $true'
Assert-Contains 'backup fails closed before migration' "Pre-migration backup failed; migration was not started."
Assert-Contains 'migration failure fails closed' "Prisma migrate deploy failed; inspect migration status before retrying."
Assert-Contains 'integration failure fails closed' 'Counselor integration run $run failed'
Assert-Contains 'IntegrationOnly returns before migration invocation' "if(`$mode -eq 'IntegrationOnly') { Invoke-IntegrationTwice; return }"
Assert-Contains 'automatic synthetic fixture provisioning' "scripts/qa/counselor-batch1-fixtures.ts','provision'"
Assert-Contains 'Batch 2 fixture helper creates a run-unique eligible Course and TrainingBatch' 'create run-unique eligible academic Course and TrainingBatch'
Assert-Contains 'Batch 2 academic fixture IDs and codes are returned and passed to the test process' 'AWFISHUB_COUNSELOR_COURSE_ID=[string]$fixture.courseId; $fixtureMap.AWFISHUB_COUNSELOR_BATCH_ID=[string]$fixture.batchId'
Assert-Contains 'Batch 2 test requires the exact provided eligible Course and batch IDs' 'WHERE c.id=${courseId!}::uuid AND b.id=${batchId!}::uuid'
Assert-Contains 'Batch 2 cleanup deletes only matching exact run-scoped academic fixture rows' 'where: { id: fixture.batchId, code: fixture.batchCode, courseId: fixture.courseId, status: ''PLANNED'' }'
Assert-Contains 'course cleanup uses supported ARCHIVED lifecycle instead of guarded DELETE' "data: { status: 'ARCHIVED' }"
Assert-Contains 'course and batch cleanup verifies resulting database state' 'run-specific academic course was not verified in the ARCHIVED lifecycle state'
Assert-Contains 'exact fixture cleanup is guaranteed after each run' "scripts/qa/counselor-batch1-fixtures.ts','cleanup'"
if($source.Contains('Enter verified local synthetic Employee UUID')) { throw 'FAIL: manual fixture UUID prompt remains' }; Write-Host 'PASS: no manual fixture UUID prompt.'
Assert-Contains 'private ACL uses access-only APIs' '[System.IO.Directory]::GetAccessControl($archiveDir,$accessSection)'
Assert-Contains 'owner and runtime credentials remain exact configured roles' "ValidateSet('awfishub_dev','awfishub_t_app','postgres')"
Assert-Contains 'Founder fixture query quotes active role column' 'r."isActive"'
Assert-Contains 'Counselor fixture query quotes activeSlot identifier' 'er."activeSlot"'
if($source.Contains('r."isActive''')) { throw 'FAIL: malformed isActive identifier quoting remains in fixture query' }; Write-Host 'PASS: fixture status SQL identifier quoting.'
& (Join-Path $PSScriptRoot 'test-counselor-verification-output.ps1')
Write-Host 'PASS: PowerShell 5.1 parser and execution-path static checks.'
