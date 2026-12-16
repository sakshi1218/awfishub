$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'counselor-migration-reconciliation.psm1') -Force
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$migrationRoot = Join-Path $repo 'prisma/migrations'
$sourceRows = @(Get-ChildItem -LiteralPath $migrationRoot -Directory | Where-Object Name -Match '^\d{14}_.+' | Sort-Object Name | ForEach-Object {
  [pscustomobject]@{ Name = $_.Name; Hash = (Get-FileHash -LiteralPath (Join-Path $_.FullName 'migration.sql') -Algorithm SHA256).Hash.ToLowerInvariant() }
})
$pinned = @{
  '20261223100000_counselor_batch1_inquiries'='a8c46cc8f510bddfcd0f704a2a19a310d2b41b6ced0cb1088db72b76440b466b'
  '20261223110000_counselor_actor_helper_execute'='6cecea0644c540a96bcdc2171af9dddd52ed5363fdc68677b532ae8e26aa6c3e'
  '20261224100000_counselor_batch2_operations'='fbb505dbbe135b6d154d063f5d4e2bae2bfae87f3019d8456d5db456114fb066'
}
$allowedRollbacks = @('20261212110000_assets','20261212130000_media')
$assertions = 0
function Assert-Case([string]$Name,[bool]$Condition) { if(-not $Condition){throw "FAIL: $Name"};$script:assertions++;Write-Host "PASS: $Name" }
function Assert-Throws([string]$Name,[scriptblock]$Action,[string]$Pattern) { $caught=$false;try{& $Action}catch{$caught=$_.Exception.Message -match $Pattern};Assert-Case $Name $caught }

$rendered = @()
foreach($row in $sourceRows | Where-Object Name -In @($pinned.Keys)) {
  $path=Join-Path (Join-Path $migrationRoot $row.Name) 'migration.sql'
  $rendered += New-CounselorRenderedMigration -Name $row.Name -Path $path -PinnedSha256 $pinned[$row.Name] -HostedRuntimeRole 'awfishub_runtime'
}
Assert-Case 'original migration sources render against their pinned checksums' ($rendered.Count -eq 3 -and $rendered[0].OriginalSha256 -eq $pinned[$rendered[0].Name])
Assert-Case 'only the seven reviewed runtime assertions are substituted' ((@($rendered|Measure-Object SubstitutionCount -Sum)[0].Sum) -eq 7)
$batch1=@($rendered|Where-Object Name -eq '20261223100000_counselor_batch1_inquiries')
Assert-Case 'Migration 42 remains byte-identical' ($batch1.Count -eq 1 -and $batch1[0].OriginalSha256 -ceq $batch1[0].RenderedSha256)
$counselorSql=@($sourceRows|Where-Object Name -In @($pinned.Keys)|ForEach-Object{[IO.File]::ReadAllText((Join-Path (Join-Path $migrationRoot $_.Name) 'migration.sql'))}) -join "`n"
$derivedConstraints=@(Get-CounselorExpectedConstraintNames -MigrationSql $counselorSql)
$hostedAutonamedConstraints=@('AdmissionApplication_admissionReference_check','AdmissionApplication_assignedCounselorId_fkey','AdmissionApplication_conversionStatus_check','AdmissionApplication_createdById_fkey','AdmissionApplication_inquiryId_fkey','AdmissionApplication_proposedBatchId_fkey','AdmissionApplication_reviewedById_fkey','AdmissionApplication_selectedCourseId_fkey','AdmissionApplication_status_check','AdmissionApplication_studentId_fkey','AdmissionApplication_studentName_check','CounselingSession_createdById_fkey','CounselingSession_inquiryId_fkey','CounselingSession_interactionMethod_check','CounselingSession_recommendedCourseId_fkey','CounselingSession_responsibleCounselorId_fkey','CounselingSession_status_check','CounselorAdmissionHistory_actorId_fkey','CounselorAdmissionHistory_admissionId_fkey','CounselorFollowUp_assignedCounselorId_fkey','CounselorFollowUp_createdById_fkey','CounselorFollowUp_inquiryId_fkey','CounselorFollowUp_interactionMethod_check','CounselorFollowUp_priority_check','CounselorFollowUp_purpose_check','CounselorFollowUp_status_check','CounselorInquiryAssignmentHistory_reason_check','CounselorOperationHistory_actorId_fkey','CounselorOperationHistory_entityType_check','CounselorOperationHistory_inquiryId_fkey')
Assert-Case 'catalog expectation derives all 30 PostgreSQL-generated CHECK, FK and UNIQUE names from migration sources' (@(Compare-Object -ReferenceObject ($hostedAutonamedConstraints|Sort-Object) -DifferenceObject ($derivedConstraints|Where-Object {$_ -in $hostedAutonamedConstraints}|Sort-Object)).Count -eq 0 -and @($hostedAutonamedConstraints|Where-Object {$_ -notin $derivedConstraints}).Count -eq 0)

# Exact hosted pre-deployment history: 41 applied, the two approved historical
# rollbacks, no unresolved rows. Exercise the same tabular shape emitted by psql.
$hostedHistoryText=@(
  $sourceRows|Select-Object -First 41|ForEach-Object { "$($_.Name)`t$($_.Hash)`tSUCCESS" }
  "$($allowedRollbacks[0])`thistorical`tROLLED_BACK"
  "$($allowedRollbacks[1])`thistorical`tROLLED_BACK"
) -join "`n"
$hostedHistory=@(ConvertFrom-CounselorMigrationHistoryText -Text $hostedHistoryText)
$hostedBaseline=Assert-CounselorMigrationHistory -Rows $hostedHistory -ExpectedSources $sourceRows -AllowedRollbacks $allowedRollbacks -ExpectedSuccessfulCount 41
Assert-Case 'exact hosted history parses as 41 successful, 2 rolled back and 0 unresolved' ($hostedHistory.Count -eq 43 -and $hostedBaseline.Successful -eq 41 -and $hostedBaseline.Unresolved -eq 0 -and $hostedBaseline.Rollbacks.Count -eq 2)
Assert-Case 'empty psql output parses as zero rows rather than a null/empty unresolved row' ((@(ConvertFrom-CounselorMigrationHistoryText -Text '')).Count -eq 0)
Assert-Throws 'explicitly unresolved timestamp state is counted and rejected' { $bad=@(ConvertFrom-CounselorMigrationHistoryText -Text "pending`tchecksum`tUNRESOLVED");Assert-CounselorMigrationHistory -Rows $bad -ExpectedSources $sourceRows -AllowedRollbacks $allowedRollbacks -ExpectedSuccessfulCount 41 } 'unresolved migration record'
$trainerStyleBackupListing=@('1; TABLE public Student awfishub_owner','2; TABLE public TrainingSession awfishub_owner','3; TABLE public _prisma_migrations awfishub_owner')
Assert-CounselorBackupListing -Listing $trainerStyleBackupListing
Assert-Case 'Trainer-style backup listing accepts required tables among unrelated listing rows' $true
Assert-Throws 'backup listing missing a required baseline table is rejected' { Assert-CounselorBackupListing -Listing @('TABLE public Student awfishub_owner','TABLE public TrainingSession awfishub_owner') } 'required baseline tables'

$tempPath=Join-Path ([IO.Path]::GetTempPath()) ("cns-reconcile-{0}.sql" -f [guid]::NewGuid().ToString('N'))
try {
  $source43=Get-Content -LiteralPath (Join-Path (Join-Path $migrationRoot '20261223110000_counselor_actor_helper_execute') 'migration.sql') -Raw
  [IO.File]::WriteAllText($tempPath,$source43.Replace('awfishub_t_app','awfishub_other_test_role'),[Text.UTF8Encoding]::new($false))
  $tempHash=(Get-FileHash -LiteralPath $tempPath -Algorithm SHA256).Hash.ToLowerInvariant()
  Assert-Throws 'unexpected SQL substitution count is rejected' { New-CounselorRenderedMigration -Name '20261223110000_counselor_actor_helper_execute' -Path $tempPath -PinnedSha256 $tempHash -HostedRuntimeRole 'awfishub_runtime' } 'Unexpected SQL substitutions'
} finally { Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue }

$helperPath=Join-Path (Join-Path $migrationRoot '20261223110000_counselor_actor_helper_execute') 'migration.sql'
Assert-Throws 'original checksum mismatch is rejected' { New-CounselorRenderedMigration -Name '20261223110000_counselor_actor_helper_execute' -Path $helperPath -PinnedSha256 ('0'*64) -HostedRuntimeRole 'awfishub_runtime' } 'Original migration checksum mismatch'
Assert-Throws 'local test runtime cannot be substituted as the hosted role' { New-CounselorRenderedMigration -Name '20261223110000_counselor_actor_helper_execute' -Path $helperPath -PinnedSha256 $pinned['20261223110000_counselor_actor_helper_execute'] -HostedRuntimeRole 'awfishub_t_app' } 'ValidateSet'

$goodRole=[pscustomobject]@{role_name='awfishub_runtime';role_exists=$true;can_login=$true;inherits=$true;is_superuser=$false;bypass_rls=$false;member_of_app=$true}
Assert-CounselorHostedRuntime $goodRole
Assert-Case 'the exact hosted restricted runtime passes role verification' $true
foreach($field in @('role_name','role_exists','can_login','inherits','is_superuser','bypass_rls','member_of_app')){
  $bad=$goodRole.PSObject.Copy();if($field -eq 'role_name'){$bad.$field='awfishub_t_app'}else{$bad.$field=if($field -in @('is_superuser','bypass_rls')){$true}else{$false}}
  Assert-Throws "incorrect hosted runtime $field is rejected" { Assert-CounselorHostedRuntime $bad } $field
}

Assert-Throws 'failed rendered transaction stops before migration registration' { Assert-CounselorTransactionExit 1 } 'no migration history registration is permitted'
Assert-Case 'successful rendered transaction may proceed to schema verification' ((Assert-CounselorTransactionExit 0) -eq $null)

$allNames=@($sourceRows|ForEach-Object Name)
$partialPlan=Get-CounselorReconciliationPlan -SchemaState EXACT -ExpectedMigrationNames $allNames -SuccessfulMigrationNames @($allNames|Select-Object -First 42) -Resume
Assert-Case 'partial migration-history registration resumes with only missing migrations' ($partialPlan.Action -eq 'REGISTER' -and ($partialPlan.Register -join ',') -eq ($allNames[42..43] -join ','))
$completePlan=Get-CounselorReconciliationPlan -SchemaState EXACT -ExpectedMigrationNames $allNames -SuccessfulMigrationNames $allNames -Resume
Assert-Case 'fully registered history resumes as complete without SQL execution' ($completePlan.Action -eq 'COMPLETE' -and $completePlan.Register.Count -eq 0)
Assert-Throws 'resume refuses to reapply committed SQL if the exact schema is absent' { Get-CounselorReconciliationPlan -SchemaState ABSENT -ExpectedMigrationNames $allNames -SuccessfulMigrationNames @($allNames|Select-Object -First 41) -Resume } 'will not be reapplied'

$history=@()
for($i=0;$i -lt 44;$i++){$history += [pscustomobject]@{Name=$sourceRows[$i].Name;Checksum=$sourceRows[$i].Hash;Finished=$true;RolledBack=$false}}
$history += @(
  [pscustomobject]@{Name=$allowedRollbacks[0];Checksum='historical';Finished=$false;RolledBack=$true},
  [pscustomobject]@{Name=$allowedRollbacks[1];Checksum='historical';Finished=$false;RolledBack=$true}
)
$finalHistory=Assert-CounselorMigrationHistory -Rows $history -ExpectedSources $sourceRows -AllowedRollbacks $allowedRollbacks -ExpectedSuccessfulCount 44
Assert-Case 'final history accepts 44 exact checksums and only the two approved rollbacks' ($finalHistory.Successful -eq 44 -and $finalHistory.Unresolved -eq 0 -and $finalHistory.Rollbacks.Count -eq 2)
$badRollbacks=@($history)+[pscustomobject]@{Name='20261212150000_unapproved';Checksum='historical';Finished=$false;RolledBack=$true}
Assert-Throws 'unexpected rollback prevents final migration history acceptance' { Assert-CounselorMigrationHistory -Rows $badRollbacks -ExpectedSources $sourceRows -AllowedRollbacks $allowedRollbacks -ExpectedSuccessfulCount 44 } 'unexpected or missing approved rollback'
$partialHistory=@($history|Where-Object Name -cne $sourceRows[-1].Name)
Assert-Throws 'partial history is rejected by the final-history assertion' { Assert-CounselorMigrationHistory -Rows $partialHistory -ExpectedSources $sourceRows -AllowedRollbacks $allowedRollbacks -ExpectedSuccessfulCount 44 } 'Expected 44 successful'

$secure=[ordered]@{SchemaExact=$true;ConstraintsExact=$true;IndexesExact=$true;TriggersExact=$true;FunctionsExact=$true;PoliciesExact=$true;GrantsExact=$true;RlsEnabled=$true;FunctionsInvoker=$true;PublicExecuteRevoked=$true;RuntimeContract=$true;RuntimePrivileges=$true;WorkspaceContractsPreserved=$true;CounselorPermissionCount=15}
Assert-CounselorPostDeploySnapshot $secure
Assert-Case 'complete schema and security verification accepts the reviewed state' $true
$secure.PublicExecuteRevoked=$false
Assert-Throws 'unauthorized PUBLIC execute grant blocks history registration' { Assert-CounselorPostDeploySnapshot $secure } 'PublicExecuteRevoked'

$manifest=[ordered]@{Version=1;ProjectRef='dvhunjdjfvowkbtmmvsf';HostedRuntimeRole='awfishub_runtime';State='Prepared';Migrations=@(@{Name='example';OriginalSha256=('a'*64);RenderedSha256=('b'*64);SubstitutionCount=1;Substitution="'awfishub_t_app' -> 'awfishub_runtime'"});ManifestSha256=''}
$manifest.ManifestSha256=Get-CounselorManifestDigest $manifest
$manifestRoundTrip=$manifest|ConvertTo-Json -Depth 10|ConvertFrom-Json
Assert-CounselorManifest $manifestRoundTrip
Assert-Case 'reconciliation manifest digest survives serialization and verification' $true
$manifestRoundTrip.ProjectRef='wrong-project'
Assert-Throws 'manifest target tampering is rejected' { Assert-CounselorManifest $manifestRoundTrip } 'manifest target mismatch'

# Exercise ResumeReconciliation's full manifest control flow against a temporary
# copy of the operator's actual committed manifest. Registration is simulated in
# memory; only the temporary manifest copy is atomically rewritten.
$manifestRoot=Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
$actualManifestFile=Get-ChildItem -LiteralPath $manifestRoot -Directory -Filter 'dvhunjdjfvowkbtmmvsf-counselor-42-44-*' | Sort-Object LastWriteTime -Descending | ForEach-Object { Join-Path $_.FullName 'manifest.json' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if(-not $actualManifestFile){throw 'The actual SqlCommitted Counselor manifest needed for the resume regression was not found.'}
$actualManifestText=Get-Content -LiteralPath $actualManifestFile -Raw
$actualManifestBefore=ConvertFrom-Json $actualManifestText
Assert-CounselorManifest $actualManifestBefore
Assert-Case 'actual operator manifest is the unregistered SqlCommitted resume input' ($actualManifestBefore.State -eq 'SqlCommitted' -and @($actualManifestBefore.RegisteredMigrationNames).Count -eq 0 -and -not $actualManifestBefore.PSObject.Properties['PostDeployRolePermissionFingerprint'] -and -not $actualManifestBefore.PSObject.Properties['PostDeployPermissionFingerprint'])
$tempResumeDir=Join-Path ([IO.Path]::GetTempPath()) ("cns-resume-manifest-{0}" -f [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempResumeDir|Out-Null
try {
  $resumeManifestPath=Join-Path $tempResumeDir 'manifest.json';Copy-Item -LiteralPath $actualManifestFile -Destination $resumeManifestPath
  $resumeManifest=Get-Content -LiteralPath $resumeManifestPath -Raw|ConvertFrom-Json
  $manifestEvidence=$resumeManifest.BackupSha256
  Set-CounselorManifestProperty -Manifest $resumeManifest -Name 'PostDeployRolePermissionFingerprint' -Value 'verified-role-fingerprint' -RequireSame
  Set-CounselorManifestProperty -Manifest $resumeManifest -Name 'PostDeployPermissionFingerprint' -Value 'verified-permission-fingerprint' -RequireSame
  $script:resumeSimulatedSuccess=@($allNames|Select-Object -First 41);$script:resumeSimulatedRegistrations=@();$script:resumeSimulatedSaveCount=0;$script:resumeFinalVerified=$false
  $mockRegister={param($name)$script:resumeSimulatedRegistrations+=@($name);$script:resumeSimulatedSuccess+=@($name)}
  $mockVerify={param($value)if($script:resumeSimulatedSuccess.Count -ne 44 -or $value.BackupSha256 -cne $manifestEvidence){throw 'Non-writing resume final verification failed.'};$script:resumeFinalVerified=$true}
  $mockSave={param($value)$script:resumeSimulatedSaveCount++;Save-CounselorManifestAtomic -Path $resumeManifestPath -Manifest $value;$reread=Get-Content -LiteralPath $resumeManifestPath -Raw|ConvertFrom-Json;Assert-CounselorManifest $reread}
  $resumeResult=Invoke-CounselorManifestResumeFlow -Manifest $resumeManifest -SchemaState EXACT -ExpectedMigrationNames $allNames -SuccessfulMigrationNames @($script:resumeSimulatedSuccess) -RegisterMigration $mockRegister -VerifyFinal $mockVerify -SaveManifest $mockSave
  Assert-Case 'full non-writing resume flow registers only migrations 42-44 in sequence' ($resumeResult.Action -eq 'REGISTER' -and ($script:resumeSimulatedRegistrations -join ',') -eq ($allNames[41..43] -join ',') -and $script:resumeSimulatedSuccess.Count -eq 44)
  Assert-Case 'resume atomically saves each registration and final completion with valid digests' ($script:resumeSimulatedSaveCount -eq 4 -and $script:resumeFinalVerified -and -not (Test-Path -LiteralPath "$resumeManifestPath.tmp"))
  $resumedCopy=Get-Content -LiteralPath $resumeManifestPath -Raw|ConvertFrom-Json;Assert-CounselorManifest $resumedCopy
  Assert-Case 'resume adds absent fingerprints while preserving original backup, migration and manifest evidence' ($resumedCopy.State -eq 'Completed' -and $resumedCopy.BackupSha256 -ceq $actualManifestBefore.BackupSha256 -and $resumedCopy.CombinedSqlSha256 -ceq $actualManifestBefore.CombinedSqlSha256 -and $resumedCopy.Migrations.Count -eq 3 -and $resumedCopy.PostDeployRolePermissionFingerprint -ceq 'verified-role-fingerprint' -and $resumedCopy.PostDeployPermissionFingerprint -ceq 'verified-permission-fingerprint' -and $resumedCopy.CompletedAtUtc)
  Assert-Case 'actual source manifest was not changed by the temporary resume simulation' ((Get-Content -LiteralPath $actualManifestFile -Raw) -ceq $actualManifestText)

  $verifyCopyPath=Join-Path $tempResumeDir 'verify-only-manifest.json';Copy-Item -LiteralPath $actualManifestFile -Destination $verifyCopyPath
  $verifyCopy=Get-Content -LiteralPath $verifyCopyPath -Raw|ConvertFrom-Json;$script:resumeSimulatedRegistrations=@();$script:resumeSimulatedSaveCount=0;$script:resumeFinalVerified=$false;$script:resumeSimulatedSuccess=@($allNames)
  $verifyResult=Invoke-CounselorManifestResumeFlow -Manifest $verifyCopy -SchemaState EXACT -ExpectedMigrationNames $allNames -SuccessfulMigrationNames $allNames -RegisterMigration $mockRegister -VerifyFinal $mockVerify -SaveManifest $mockSave -VerifyOnly
  Assert-Case 'VerifyOnly completes and saves without calling migration registration' ($verifyResult.Action -eq 'COMPLETE' -and $verifyResult.State -eq 'Completed' -and $script:resumeSimulatedRegistrations.Count -eq 0 -and $script:resumeSimulatedSaveCount -eq 1 -and $script:resumeFinalVerified)
  Assert-Throws 'existing post-deploy fingerprint evidence cannot be overwritten' { Set-CounselorManifestProperty -Manifest $resumedCopy -Name 'PostDeployRolePermissionFingerprint' -Value 'different-evidence' -RequireSame } 'evidence conflict'
} finally { Remove-Item -LiteralPath $tempResumeDir -Recurse -Force -ErrorAction SilentlyContinue }

$runner=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'deploy-counselor-migrations-42-44.ps1') -Raw
 $stateFunctionStart=$runner.IndexOf('function Assert-CounselorState(');$stateFunctionEnd=$runner.IndexOf('function Write-DryRunSql',$stateFunctionStart);$stateFunction=$runner.Substring($stateFunctionStart,$stateFunctionEnd-$stateFunctionStart)
Assert-Case 'pre-deployment schema check returns using catalog-only state before absent-table privilege checks' ($stateFunction.IndexOf('if(-not $after){$schemaState=Get-CounselorSchemaPresence') -ge 0 -and $stateFunction.IndexOf('if(-not $after){$schemaState=Get-CounselorSchemaPresence') -lt $stateFunction.IndexOf('has_table_privilege('))
Assert-Case 'post-deployment constraints use migration-derived PostgreSQL generated names' ($runner -match 'Get-CounselorExpectedConstraintNames -MigrationSql \$allSql')
Assert-Case 'runner verifies exact schema before history resolution and never runs Prisma migrate deploy' ($runner.IndexOf('$null=Assert-CounselorState $true $manifest') -lt $runner.IndexOf("Invoke-ResolvePlan -schemaState 'EXACT' -manifest `$manifest") -and $runner -notmatch 'migrate deploy')
Assert-Case 'runner has an explicit history-only resume mode' ($runner -match 'ResumeReconciliation' -and $runner -match 'SQL will not be reapplied')
Assert-Case 'runner checks psql transaction success before history registration' ($runner.IndexOf('Assert-CounselorTransactionExit $LASTEXITCODE') -lt $runner.IndexOf('Register-MissingHistory -names $plan.Register'))
Assert-Case 'runner delegates array-safe archive verification to the focused helper' ($runner -match 'Assert-CounselorBackupListing -Listing @\(\$listing\)' -and $runner -notmatch '\$listing\s+-notmatch')
$resumeStart=$runner.IndexOf('if($ResumeReconciliation -or $VerifyOnly)');$resumeEnd=$runner.IndexOf('Assert-History 41;Assert-CounselorState $false',$resumeStart);$resumeBlock=$runner.Substring($resumeStart,$resumeEnd-$resumeStart)
Assert-Case 'resume route uses the manifest-only flow and cannot call the SQL transaction executor' ($resumeBlock -match 'Invoke-CounselorManifestResumeFlow' -and $resumeBlock -notmatch 'Write-DeploySql')

Write-Host "PASS: $assertions focused Counselor hosted reconciliation regressions passed; no database connection or hosted write occurred."
