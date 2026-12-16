[CmdletBinding()]
param([switch]$PreflightOnly,[switch]$Deploy,[switch]$VerifyOnly,[switch]$PrepareReconciliation,[switch]$ResumeReconciliation,[string]$ManifestPath)
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSScriptRoot 'counselor-migration-reconciliation.psm1') -Force
$projectRef='dvhunjdjfvowkbtmmvsf';$pooler='aws-1-ap-southeast-1.pooler.supabase.com';$port=5432;$database='postgres'
$migrationLogin="awfishub_owner.$projectRef";$backupLogin="postgres.$projectRef"
$target=@(
 [pscustomobject]@{Name='20261223100000_counselor_batch1_inquiries';Hash='a8c46cc8f510bddfcd0f704a2a19a310d2b41b6ced0cb1088db72b76440b466b'},
 [pscustomobject]@{Name='20261223110000_counselor_actor_helper_execute';Hash='6cecea0644c540a96bcdc2171af9dddd52ed5363fdc68677b532ae8e26aa6c3e'},
 [pscustomobject]@{Name='20261224100000_counselor_batch2_operations';Hash='fbb505dbbe135b6d154d063f5d4e2bae2bfae87f3019d8456d5db456114fb066'}
)
$allowedHistoricalRollbacks=@('20261212110000_assets','20261212130000_media')
$root=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if((Get-Location).Path -cne $root){throw 'Run from the AWfisHub repository root.'}
if(@(@($PreflightOnly,$Deploy,$VerifyOnly,$PrepareReconciliation,$ResumeReconciliation)|Where-Object {$_}).Count -gt 1){throw 'Choose only one mode.'}
if(($ResumeReconciliation -or $VerifyOnly) -and -not $ManifestPath){throw 'Resume and post-deployment verification require -ManifestPath.'}
$dirs=@(Get-ChildItem prisma/migrations -Directory|Where-Object Name -Match '^\d{14}_.+'|Sort-Object Name)
if($dirs.Count -ne 44 -or (Compare-Object @($dirs|Select-Object -Last 3 -ExpandProperty Name) @($target.Name)).Count){throw 'Expected exactly 44 migration sources ending with the three Counselor migrations.'}
foreach($migration in $target){$file=Join-Path (Join-Path 'prisma/migrations' $migration.Name) 'migration.sql';if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Missing source: $($migration.Name)."};if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $migration.Hash){throw "Reviewed SHA-256 mismatch: $($migration.Name)."}}
foreach($cmd in @('psql.exe','pg_dump.exe','pg_restore.exe','node.exe')){if(-not(Get-Command $cmd -ErrorAction SilentlyContinue)){throw "Required command missing: $cmd"}}
if(-not(Test-Path 'node_modules/@prisma/engines/schema-engine-windows.exe')){throw 'Prisma schema engine missing.'}
if($PrepareReconciliation){
 $prepared=@(foreach($migration in $target){$path=Join-Path (Join-Path 'prisma/migrations' $migration.Name) 'migration.sql';New-CounselorRenderedMigration -Name $migration.Name -Path $path -PinnedSha256 $migration.Hash -HostedRuntimeRole 'awfishub_runtime'})
 $preparedParts=@(foreach($item in $prepared){[regex]::Replace([regex]::Replace($item.RenderedText,'(?m)^BEGIN;\s*$',''),'(?m)^COMMIT;\s*$','')});$preparedNl=[Environment]::NewLine;$preparedCombined='BEGIN;'+$preparedNl+($preparedParts -join $preparedNl)+'COMMIT;'+$preparedNl
 Write-Host "COUNSELOR HOSTED RENDER DIFF for $projectRef (source files unchanged):"
 foreach($migration in $prepared){foreach($line in $migration.Diff){Write-Host ("{0}:{1}: -{2}" -f $migration.Name,$line.Line,$line.Before);Write-Host ("{0}:{1}: +{2}" -f $migration.Name,$line.Line,$line.After)}}
 $manifest=[ordered]@{Version=1;ProjectRef=$projectRef;HostedRuntimeRole='awfishub_runtime';GeneratedAtUtc=[DateTime]::UtcNow.ToString('o');CombinedSqlSha256=(Get-CounselorSha256Text $preparedCombined);Migrations=@($prepared|ForEach-Object{[ordered]@{Name=$_.Name;OriginalSha256=$_.OriginalSha256;RenderedSha256=$_.RenderedSha256;SubstitutionCount=$_.SubstitutionCount;Substitution=$_.Substitution;Diff=@($_.Diff)}})}
 Set-CounselorManifestProperty -Manifest $manifest -Name 'ManifestSha256' -Value (Get-CounselorManifestDigest $manifest)
 Write-Host 'RECONCILIATION MANIFEST:';Write-Output ($manifest|ConvertTo-Json -Depth 10)
 return
}
if(-not $PreflightOnly -and -not $Deploy -and -not $VerifyOnly -and -not $ResumeReconciliation){Write-Host "PASS: migration 42-44 source checksums pinned for development $projectRef; no cloud connection.";return}
if($Deploy){if((Read-Host "Type DEPLOY-COUNSELOR-42-44-$projectRef to authorize this hosted development write") -cne "DEPLOY-COUNSELOR-42-44-$projectRef"){throw 'Confirmation mismatch; no connection opened.'};if((Read-Host 'Confirm a verified restore point by typing RESTORE-POINT-VERIFIED') -cne 'RESTORE-POINT-VERIFIED'){throw 'Restore-point confirmation mismatch; no connection opened.'}}
if($ResumeReconciliation){if(-not $ManifestPath){throw 'Resume requires -ManifestPath from the prior deployment attempt.'};if((Read-Host "Type RESUME-COUNSELOR-42-44-$projectRef to authorize migration-history registration only") -cne "RESUME-COUNSELOR-42-44-$projectRef"){throw 'Resume confirmation mismatch; no connection opened.'}}
$ownerCredential=Get-Credential -UserName $migrationLogin -Message "Migration identity for development project $projectRef"
if(-not $ownerCredential -or $ownerCredential.UserName -cne $migrationLogin){throw 'Exact project-scoped migration identity required.'}
$backupCredential=$null;if($Deploy){$backupCredential=Get-Credential -UserName $backupLogin -Message "Backup-only identity for development project $projectRef";if(-not $backupCredential -or $backupCredential.UserName -cne $backupLogin){throw 'Exact project-scoped backup identity required.'}}
$ownerPtr=[IntPtr]::Zero;$backupPtr=[IntPtr]::Zero;$ownerPassword=$null;$backupPassword=$null
$savedNames=@('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED');$saved=@{};foreach($name in $savedNames){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
function Set-DbLogin([string]$login,[string]$password){$env:PGHOST=$pooler;$env:PGPORT="$port";$env:PGDATABASE=$database;$env:PGUSER=$login;$env:PGPASSWORD=$password;$env:PGSSLMODE='require'}
function Db-Url([string]$login,[string]$password){return ('postgresql://{0}:{1}@{2}:{3}/{4}?schema=public&sslmode=require' -f [Uri]::EscapeDataString($login),[Uri]::EscapeDataString($password),$pooler,$port,$database)}
function Sql([string]$query){$out=$query|& psql.exe -X -qAt -v ON_ERROR_STOP=1;if($LASTEXITCODE -ne 0){throw "Development verification query failed (psql $LASTEXITCODE)."};return [string]::Join([Environment]::NewLine,[string[]]@($out)).Trim()}
function SourceRows{return @($dirs|ForEach-Object{[pscustomobject]@{Name=$_.Name;Hash=(Get-FileHash (Join-Path $_.FullName 'migration.sql') -Algorithm SHA256).Hash.ToLowerInvariant()}})}
function Assert-Identity{$identity=Sql 'SELECT current_database()||''|''||current_user||''|''||coalesce((SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1),''MISSING'')||''|''||coalesce((SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1),''MISSING'');';$p=$identity.Split('|');if($p.Count -ne 4 -or $p[0] -cne 'postgres' -or $p[1] -cne 'awfishub_owner' -or $p[2] -cne 'development' -or $p[3] -cne $projectRef){throw 'Connected database is not the allowlisted development project.'};Write-Host "PASS: target identity is development project $projectRef."}
function Read-History {
 # Match the proven Trainer verifier: PostgreSQL classifies NULL timestamps and
 # counts unresolved rows before PowerShell parses the successful/rollback rows.
 $unresolved=[int](Sql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;')
 $rowsSql=Sql @'
SELECT migration_name || chr(9) || checksum || chr(9) ||
       CASE WHEN finished_at IS NOT NULL AND rolled_back_at IS NOT NULL THEN 'INVALID'
            WHEN finished_at IS NOT NULL THEN 'SUCCESS'
            WHEN rolled_back_at IS NOT NULL THEN 'ROLLED_BACK'
            ELSE 'UNRESOLVED' END
FROM public."_prisma_migrations"
ORDER BY migration_name;
'@
 $rows=@(ConvertFrom-CounselorMigrationHistoryText -Text $rowsSql)
 if($unresolved -ne @($rows|Where-Object { -not $_.Finished -and -not $_.RolledBack }).Count){throw 'Migration history unresolved-row count differs between the Trainer-style SQL count and row classification.'}
 return $rows
}
function Assert-History([int]$count){$result=Assert-CounselorMigrationHistory -Rows @(Read-History) -ExpectedSources @(SourceRows) -AllowedRollbacks $allowedHistoricalRollbacks -ExpectedSuccessfulCount $count;Write-Host "PASS: $($result.Successful) successful checksums; zero unresolved; exactly two approved historical rollbacks."}
function Assert-HostedRuntime {
 $json=Sql @'
SELECT json_build_object('role_name','awfishub_runtime','role_exists',r.oid IS NOT NULL,
 'can_login',coalesce(r.rolcanlogin,false),'inherits',coalesce(r.rolinherit,false),
 'is_superuser',coalesce(r.rolsuper,false),'bypass_rls',coalesce(r.rolbypassrls,false),
 'member_of_app',CASE WHEN r.oid IS NULL OR a.oid IS NULL THEN false ELSE pg_has_role(r.oid,a.oid,'MEMBER') END)::text
FROM (SELECT to_regrole('awfishub_runtime') AS oid) x LEFT JOIN pg_roles r ON r.oid=x.oid
LEFT JOIN pg_roles a ON a.rolname='awfishub_app';
'@
 $role=$json|ConvertFrom-Json;Assert-CounselorHostedRuntime $role;return $role
}
function Get-RenderedSet {
 return @(foreach($migration in $target){$path=Join-Path (Join-Path 'prisma/migrations' $migration.Name) 'migration.sql';New-CounselorRenderedMigration -Name $migration.Name -Path $path -PinnedSha256 $migration.Hash -HostedRuntimeRole 'awfishub_runtime'})
}
function Get-CombinedRenderedSql($rendered){$parts=@();foreach($item in $rendered){$sql=$item.RenderedText;if([regex]::Matches($sql,'(?m)^BEGIN;\s*$').Count -ne 1 -or [regex]::Matches($sql,'(?m)^COMMIT;\s*$').Count -ne 1){throw "Unexpected transaction boundaries in $($item.Name)."};$sql=[regex]::Replace($sql,'(?m)^BEGIN;\s*$','');$sql=[regex]::Replace($sql,'(?m)^COMMIT;\s*$','');$parts+=$sql};$nl=[Environment]::NewLine;return ('BEGIN;'+$nl+($parts -join $nl)+'COMMIT;'+$nl)}
function Save-Manifest($manifest){Save-CounselorManifestAtomic -Path $script:manifestFile -Manifest $manifest}
function Register-MissingHistory([string[]]$names,$manifest){foreach($name in $names){$result=& node.exe 'node_modules/prisma/build/index.js' migrate resolve --applied $name;if($LASTEXITCODE -ne 0){throw "Prisma migrate resolve failed for $name; do not rerun SQL. Resume with the recorded manifest after verification."};Set-CounselorManifestProperty -Manifest $manifest -Name 'RegisteredMigrationNames' -Value (@($manifest.RegisteredMigrationNames)+$name);Set-CounselorManifestProperty -Manifest $manifest -Name 'State' -Value 'Registering';Save-Manifest $manifest};Assert-History 44;Set-CounselorManifestProperty -Manifest $manifest -Name 'State' -Value 'Completed';Set-CounselorManifestProperty -Manifest $manifest -Name 'CompletedAtUtc' -Value ([DateTime]::UtcNow.ToString('o')) -IfAbsent;Save-Manifest $manifest}
function Compare-Names([string]$label,[string[]]$expected,[string[]]$actual,[switch]$Subset){$e=@($expected|Sort-Object -Unique);$a=@($actual|Sort-Object -Unique);$diff=@(Compare-Object -ReferenceObject $e -DifferenceObject $a);if($Subset){$diff=@($diff|Where-Object SideIndicator -eq '<=')};if($diff.Count){throw "$label catalog mismatch: $(($diff|ForEach-Object{"$($_.SideIndicator)$($_.InputObject)"}) -join ', ')."}}
function Get-WorkspaceContract {
 $json=Sql @'
SELECT json_build_object(
 'rolePermissions',md5(coalesce((SELECT string_agg(r."code"||'|'||p."code"||'|'||rp."scope",E'\n' ORDER BY r."code",p."code") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code" IN ('ADMIN','EMPLOYEE','HR','TRAINER')),'')),
 'permissions',md5(coalesce((SELECT string_agg(DISTINCT p."code"||'|'||p."module"||'|'||p."action"||'|'||p."isSensitive"::text,E'\n' ORDER BY p."code"||'|'||p."module"||'|'||p."action"||'|'||p."isSensitive"::text) FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code" IN ('ADMIN','EMPLOYEE','HR','TRAINER')),''))
)::text;
'@
 return ($json|ConvertFrom-Json)
}
function Assert-CounselorState([bool]$after,$manifest=$null){
 # A pre-deployment baseline intentionally has none of these relations.
 # Check only pg_catalog here; the post-deployment permission query below
 # calls has_table_privilege on Counselor tables and must run only after they exist.
 if(-not $after){$schemaState=Get-CounselorSchemaPresence;if($schemaState -ne 'ABSENT'){throw "Expected no Counselor tables before deployment; found state $schemaState."};return}
 $allSql=@($target|ForEach-Object{[IO.File]::ReadAllText((Join-Path (Join-Path 'prisma/migrations' $_.Name) 'migration.sql'))}) -join "`n"
 $expectedTables=@([regex]::Matches($allSql,'(?im)^CREATE TABLE public\."([^"]+)"')|ForEach-Object{$_.Groups[1].Value})
 $tableSql="'"+($expectedTables -join "','")+"'"
 $expectedIndexes=@([regex]::Matches($allSql,'(?im)^CREATE (?:UNIQUE )?INDEX\s+"([^"]+)"')|ForEach-Object{$_.Groups[1].Value})+@($expectedTables|ForEach-Object{"$($_)_pkey"})+@('StudentInquiry_reference_key','AdmissionApplication_admissionReference_key','AdmissionApplication_enrollmentId_key')
 $expectedConstraints=@(Get-CounselorExpectedConstraintNames -MigrationSql $allSql)+@('StudentInquiry_reference_key','AdmissionApplication_admissionReference_key')
 $expectedTriggers=@([regex]::Matches($allSql,'(?im)^CREATE TRIGGER\s+"([^"]+)"')|ForEach-Object{$_.Groups[1].Value})
 $expectedFunctions=@([regex]::Matches($allSql,'(?im)^CREATE FUNCTION public\.([a-z0-9_]+)\(')|ForEach-Object{$_.Groups[1].Value})
 $expectedPolicies=@([regex]::Matches($allSql,'(?im)^CREATE POLICY\s+(\w+)\s+ON public\."([^"]+)"')|ForEach-Object{"$($_.Groups[2].Value)|$($_.Groups[1].Value)"})
 $functionSql="'"+($expectedFunctions -join "','")+"'"
 $json=Sql @"
WITH target AS (SELECT unnest(ARRAY[$tableSql]::text[]) AS name),
policy_rows AS (SELECT tablename||'|'||policyname AS key, roles @> ARRAY['awfishub_app']::name[] AS app_role FROM pg_policies WHERE schemaname='public' AND tablename IN (SELECT name FROM target))
SELECT json_build_object(
 'tables',(SELECT coalesce(array_agg(c.relname ORDER BY c.relname),'{}') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN (SELECT name FROM target)),
 'rlsTables',(SELECT coalesce(array_agg(c.relname ORDER BY c.relname),'{}') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (SELECT name FROM target) AND c.relrowsecurity),
 'indexes',(SELECT coalesce(array_agg(indexname ORDER BY indexname),'{}') FROM pg_indexes WHERE schemaname='public' AND tablename IN (SELECT name FROM target)),
 'constraints',(SELECT coalesce(array_agg(conname ORDER BY conname),'{}') FROM pg_constraint WHERE conrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (SELECT name FROM target))),
 'triggers',(SELECT coalesce(array_agg(t.tgname ORDER BY t.tgname),'{}') FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (SELECT name FROM target))),
 'functions',(SELECT coalesce(array_agg(p.proname ORDER BY p.proname),'{}') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ($functionSql)),
 'functionSecurity',NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ($functionSql) AND (p.prosecdef OR NOT EXISTS(SELECT 1 FROM unnest(p.proconfig) cfg WHERE replace(cfg,' ','')='search_path=pg_catalog,public,pg_temp'))),
 'publicExecuteRevoked',NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ($functionSql) AND a.grantee=0 AND a.privilege_type='EXECUTE'),
 'policies',(SELECT coalesce(array_agg(key ORDER BY key),'{}') FROM policy_rows),
 'policiesUseAppRole',NOT EXISTS(SELECT 1 FROM policy_rows WHERE NOT app_role),
 'appPrivileges',
   has_table_privilege('awfishub_app','public."StudentInquiry"','SELECT') AND has_table_privilege('awfishub_app','public."StudentInquiry"','INSERT') AND has_table_privilege('awfishub_app','public."StudentInquiry"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."StudentInquiry"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorInquiryAssignmentHistory"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorInquiryAssignmentHistory"','INSERT') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryAssignmentHistory"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryAssignmentHistory"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorInquiryStatusHistory"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorInquiryStatusHistory"','INSERT') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryStatusHistory"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryStatusHistory"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorInquiryActivity"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorInquiryActivity"','INSERT') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryActivity"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorInquiryActivity"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselingSession"','SELECT') AND has_table_privilege('awfishub_app','public."CounselingSession"','INSERT') AND has_table_privilege('awfishub_app','public."CounselingSession"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselingSession"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorFollowUp"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorFollowUp"','INSERT') AND has_table_privilege('awfishub_app','public."CounselorFollowUp"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorFollowUp"','DELETE') AND
   has_table_privilege('awfishub_app','public."AdmissionApplication"','SELECT') AND has_table_privilege('awfishub_app','public."AdmissionApplication"','INSERT') AND has_table_privilege('awfishub_app','public."AdmissionApplication"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."AdmissionApplication"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorOperationHistory"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorOperationHistory"','INSERT') AND NOT has_table_privilege('awfishub_app','public."CounselorOperationHistory"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorOperationHistory"','DELETE') AND
   has_table_privilege('awfishub_app','public."CounselorAdmissionHistory"','SELECT') AND has_table_privilege('awfishub_app','public."CounselorAdmissionHistory"','INSERT') AND NOT has_table_privilege('awfishub_app','public."CounselorAdmissionHistory"','UPDATE') AND NOT has_table_privilege('awfishub_app','public."CounselorAdmissionHistory"','DELETE'),
 'noExtraAppPrivileges',NOT EXISTS(SELECT 1 FROM unnest(ARRAY[$tableSql]::text[]) t(name) WHERE has_table_privilege('awfishub_app',format('public.%I',t.name),'TRUNCATE') OR has_table_privilege('awfishub_app',format('public.%I',t.name),'REFERENCES') OR has_table_privilege('awfishub_app',format('public.%I',t.name),'TRIGGER')),
 'runtimePrivileges',
   has_function_privilege('awfishub_runtime','public.counselor_inquiry_assert_actor()','EXECUTE') AND
   has_table_privilege('awfishub_runtime','public."StudentInquiry"','SELECT') AND has_table_privilege('awfishub_runtime','public."StudentInquiry"','INSERT') AND has_table_privilege('awfishub_runtime','public."StudentInquiry"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."StudentInquiry"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorInquiryAssignmentHistory"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorInquiryAssignmentHistory"','INSERT') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryAssignmentHistory"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryAssignmentHistory"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorInquiryStatusHistory"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorInquiryStatusHistory"','INSERT') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryStatusHistory"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryStatusHistory"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorInquiryActivity"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorInquiryActivity"','INSERT') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryActivity"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorInquiryActivity"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselingSession"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselingSession"','INSERT') AND has_table_privilege('awfishub_runtime','public."CounselingSession"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselingSession"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorFollowUp"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorFollowUp"','INSERT') AND has_table_privilege('awfishub_runtime','public."CounselorFollowUp"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorFollowUp"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."AdmissionApplication"','SELECT') AND has_table_privilege('awfishub_runtime','public."AdmissionApplication"','INSERT') AND has_table_privilege('awfishub_runtime','public."AdmissionApplication"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."AdmissionApplication"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorOperationHistory"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorOperationHistory"','INSERT') AND NOT has_table_privilege('awfishub_runtime','public."CounselorOperationHistory"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorOperationHistory"','DELETE') AND
   has_table_privilege('awfishub_runtime','public."CounselorAdmissionHistory"','SELECT') AND has_table_privilege('awfishub_runtime','public."CounselorAdmissionHistory"','INSERT') AND NOT has_table_privilege('awfishub_runtime','public."CounselorAdmissionHistory"','UPDATE') AND NOT has_table_privilege('awfishub_runtime','public."CounselorAdmissionHistory"','DELETE'),
 'noExtraRuntimePrivileges',NOT EXISTS(SELECT 1 FROM unnest(ARRAY[$tableSql]::text[]) t(name) WHERE has_table_privilege('awfishub_runtime',format('public.%I',t.name),'TRUNCATE') OR has_table_privilege('awfishub_runtime',format('public.%I',t.name),'REFERENCES') OR has_table_privilege('awfishub_runtime',format('public.%I',t.name),'TRIGGER')),
 'noPublicTableGrant',NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname='public' AND c.relname IN (SELECT name FROM target) AND a.grantee IN (0,coalesce(to_regrole('anon')::oid,0),coalesce(to_regrole('authenticated')::oid,0),coalesce(to_regrole('service_role')::oid,0)))
)::text;
"@
 $catalog=$json|ConvertFrom-Json
 Compare-Names 'Counselor tables' $expectedTables @($catalog.tables)
 Compare-Names 'Counselor constraints' $expectedConstraints @($catalog.constraints)
 Compare-Names 'Counselor indexes' $expectedIndexes @($catalog.indexes)
 Compare-Names 'Counselor triggers' $expectedTriggers @($catalog.triggers)
 Compare-Names 'Counselor functions' $expectedFunctions @($catalog.functions)
 Compare-Names 'Counselor RLS policies' $expectedPolicies @($catalog.policies)
 if(@($catalog.rlsTables).Count -ne 9 -or -not $catalog.functionSecurity -or -not $catalog.publicExecuteRevoked -or -not $catalog.policiesUseAppRole -or -not $catalog.appPrivileges -or -not $catalog.noExtraAppPrivileges -or -not $catalog.runtimePrivileges -or -not $catalog.noExtraRuntimePrivileges -or -not $catalog.noPublicTableGrant){throw 'Counselor security catalog verification failed.'}
 $helper=Sql "SELECT has_function_privilege('awfishub_app','public.counselor_inquiry_assert_actor()','EXECUTE')::text||'|'||EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='public.counselor_inquiry_assert_actor()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE')::text;"
 if($helper -cne 'true|false'){throw 'Actor helper EXECUTE ACL is not restricted to awfishub_app.'}
 if([int](Sql "SELECT count(*) FROM public.""Permission"" WHERE ""code"" LIKE 'counselor.%';") -ne 15){throw 'Expected exactly fifteen Counselor permissions.'}
 $workspace=Get-WorkspaceContract
 if($manifest -and ($workspace.rolePermissions -cne $manifest.WorkspaceRolePermissionFingerprint -or $workspace.permissions -cne $manifest.WorkspacePermissionFingerprint)){throw 'Existing Admin, Employee, HR or Trainer permission contracts changed.'}
 if($manifest){Set-CounselorManifestProperty -Manifest $manifest -Name 'PostDeployRolePermissionFingerprint' -Value ([string]$workspace.rolePermissions) -RequireSame;Set-CounselorManifestProperty -Manifest $manifest -Name 'PostDeployPermissionFingerprint' -Value ([string]$workspace.permissions) -RequireSame}
 $permissionCount=[int](Sql "SELECT count(*) FROM public.""Permission"" WHERE ""code"" LIKE 'counselor.%';")
 Assert-CounselorPostDeploySnapshot ([pscustomobject]@{SchemaExact=$true;ConstraintsExact=$true;IndexesExact=$true;TriggersExact=$true;FunctionsExact=$true;PoliciesExact=$true;GrantsExact=($catalog.appPrivileges -and $catalog.noExtraAppPrivileges -and $catalog.noPublicTableGrant);RlsEnabled=(@($catalog.rlsTables).Count -eq 9);FunctionsInvoker=$catalog.functionSecurity;PublicExecuteRevoked=($catalog.publicExecuteRevoked -and $helper -ceq 'true|false');RuntimeContract=$true;RuntimePrivileges=($catalog.runtimePrivileges -and $catalog.noExtraRuntimePrivileges);WorkspaceContractsPreserved=$true;CounselorPermissionCount=$permissionCount})
 return $workspace
}
function Write-DryRunSql([string]$combined){$dry=$combined -replace '(?m)^COMMIT;\s*$','ROLLBACK;';$temp=Join-Path ([IO.Path]::GetTempPath()) ("awfishub-cns42-44-{0}.sql" -f [guid]::NewGuid().ToString('N'));try{[IO.File]::WriteAllText($temp,$dry,[Text.UTF8Encoding]::new($false));& psql.exe -X -q -v ON_ERROR_STOP=1 -f $temp;Assert-CounselorTransactionExit $LASTEXITCODE;Write-Host 'PASS: rendered migrations 42-44 dry-ran as one rollback-only transaction.'}finally{Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}}
function Write-DeploySql([string]$path){& psql.exe -X -q -v ON_ERROR_STOP=1 -f $path;Assert-CounselorTransactionExit $LASTEXITCODE}
function New-Manifest($rendered,[string]$combined,$workspace,$archive,$backupHash){
 $entries=@($rendered|ForEach-Object{[ordered]@{Name=$_.Name;OriginalSha256=$_.OriginalSha256;RenderedSha256=$_.RenderedSha256;SubstitutionCount=$_.SubstitutionCount;Substitution=$_.Substitution;Diff=@($_.Diff)}})
 return [ordered]@{Version=1;ProjectRef=$projectRef;HostedRuntimeRole='awfishub_runtime';State='Prepared';CreatedAtUtc=[DateTime]::UtcNow.ToString('o');Migrations=$entries;CombinedSqlSha256=(Get-CounselorSha256Text $combined);WorkspaceRolePermissionFingerprint=$workspace.rolePermissions;WorkspacePermissionFingerprint=$workspace.permissions;BackupPath=$archive;BackupSha256=$backupHash;RegisteredMigrationNames=@()}
}
function Read-Manifest([string]$path){if(-not(Test-Path -LiteralPath $path -PathType Leaf)){throw 'Reconciliation manifest does not exist.'};$manifest=Get-Content -LiteralPath $path -Raw|ConvertFrom-Json;Assert-CounselorManifest $manifest;return $manifest}
function Assert-ManifestArtifacts($manifest,[string]$path){
 $rendered=@(Get-RenderedSet);$combined=Get-CombinedRenderedSql $rendered
 if((Get-CounselorSha256Text $combined) -cne $manifest.CombinedSqlSha256){throw 'Rendered SQL checksum differs from the reviewed manifest.'}
 if($rendered.Count -ne $manifest.Migrations.Count){throw 'Reconciliation manifest migration count mismatch.'}
 for($i=0;$i -lt $rendered.Count;$i++){if($rendered[$i].Name -cne $manifest.Migrations[$i].Name -or $rendered[$i].OriginalSha256 -cne $manifest.Migrations[$i].OriginalSha256 -or $rendered[$i].RenderedSha256 -cne $manifest.Migrations[$i].RenderedSha256 -or $rendered[$i].SubstitutionCount -ne $manifest.Migrations[$i].SubstitutionCount -or $rendered[$i].Substitution -cne $manifest.Migrations[$i].Substitution){throw "Reconciliation manifest source/render mismatch: $($rendered[$i].Name)."}}
 $sqlPath=Join-Path (Split-Path -Parent $path) 'counselor-migrations-42-44-rendered.sql'
 if(-not(Test-Path -LiteralPath $sqlPath -PathType Leaf) -or (Get-FileHash -LiteralPath $sqlPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.CombinedSqlSha256){throw 'Rendered SQL artifact is missing or differs from the manifest.'}
 if((Split-Path -Parent ([IO.Path]::GetFullPath($manifest.BackupPath))) -cne (Split-Path -Parent ([IO.Path]::GetFullPath($path)))){throw 'Backup artifact is outside the restricted reconciliation directory.'}
 if(-not(Test-Path -LiteralPath $manifest.BackupPath -PathType Leaf)){throw 'Verified backup artifact from the manifest is missing.'}
 if((Get-FileHash -LiteralPath $manifest.BackupPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.BackupSha256){throw 'Verified backup archive checksum differs from the manifest.'}
 return [pscustomobject]@{Rendered=$rendered;Combined=$combined;ManifestFile=$path}
}
function Get-CounselorSchemaPresence{$count=[int](Sql "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ('StudentInquiry','CounselorInquiryAssignmentHistory','CounselorInquiryStatusHistory','CounselorInquiryActivity','CounselingSession','CounselorFollowUp','CounselorOperationHistory','AdmissionApplication','CounselorAdmissionHistory');");if($count -eq 0){return 'ABSENT'};if($count -ne 9){return 'PARTIAL'};return 'EXACT'}
function Invoke-ResolvePlan([string]$schemaState,$manifest,[switch]$Resume){
 $history=@(Read-History);$success=@($history|Where-Object{$_.Finished -and -not $_.RolledBack});$count=$success.Count
 $null=Assert-CounselorMigrationHistory -Rows $history -ExpectedSources @(SourceRows) -AllowedRollbacks $allowedHistoricalRollbacks -ExpectedSuccessfulCount $count
 $expected=@(SourceRows|ForEach-Object Name);$plan=Get-CounselorReconciliationPlan -SchemaState $schemaState -ExpectedMigrationNames $expected -SuccessfulMigrationNames @($success|ForEach-Object Name) -Resume:$Resume
 if($plan.Action -eq 'APPLY'){throw 'Apply plan must be entered only through -Deploy after backup and dry run.'}
 if($plan.Action -eq 'COMPLETE'){Assert-History 44;return}
 Register-MissingHistory -names $plan.Register -manifest $manifest
}
try{
 $ownerPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password);$ownerPassword=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPtr);if($backupCredential){$backupPtr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password);$backupPassword=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPtr)}
 Set-DbLogin $migrationLogin $ownerPassword;$env:DATABASE_URL=Db-Url $migrationLogin $ownerPassword;$env:DIRECT_URL=$env:DATABASE_URL;$env:PRISMA_SCHEMA_ENGINE_BINARY=Join-Path $root 'node_modules/@prisma/engines/schema-engine-windows.exe';$env:PRISMA_ENGINES_CHECKSUM_IGNORED='1'
 Assert-Identity
 if($PreflightOnly){Assert-History 41;Assert-CounselorState $false;$null=Assert-HostedRuntime;Write-Host 'PASS: read-only preflight verified hosted runtime, 41-migration baseline and clean Counselor schema.';return}
 if($ResumeReconciliation -or $VerifyOnly){
  $manifestFile=(Resolve-Path -LiteralPath $ManifestPath).Path;$manifest=Read-Manifest $manifestFile;$script:manifestFile=$manifestFile
  $artifact=Assert-ManifestArtifacts $manifest $manifestFile;$null=Assert-HostedRuntime
  $schemaState=Get-CounselorSchemaPresence
  if($schemaState -ne 'EXACT'){throw "Resume/verification requires the exact committed Counselor schema; found state $schemaState. SQL will not be reapplied."}
  $null=Assert-CounselorState $true $manifest
  $history=@(Read-History);$successful=@($history|Where-Object{$_.Finished -and -not $_.RolledBack});$null=Assert-CounselorMigrationHistory -Rows $history -ExpectedSources @(SourceRows) -AllowedRollbacks $allowedHistoricalRollbacks -ExpectedSuccessfulCount $successful.Count
  $registerMigration={param($name)$null=& node.exe 'node_modules/prisma/build/index.js' migrate resolve --applied $name;if($LASTEXITCODE -ne 0){throw "Prisma migrate resolve failed for $name; resume after verifying hosted history. SQL will not be reapplied."}}
  $verifyFinal={param($value)$null=Assert-CounselorState $true $value;Assert-History 44}
  $saveManifest={param($value)Save-Manifest $value}
  $flow=Invoke-CounselorManifestResumeFlow -Manifest $manifest -SchemaState 'EXACT' -ExpectedMigrationNames @(SourceRows|ForEach-Object Name) -SuccessfulMigrationNames @($successful|ForEach-Object Name) -RegisterMigration $registerMigration -VerifyFinal $verifyFinal -SaveManifest $saveManifest -VerifyOnly:$VerifyOnly
  if($VerifyOnly){Write-Host 'PASS: read-only final migration and Counselor security verification complete.';return}
  Write-Host "PASS: reconciliation resumed without reapplying SQL. Manifest: $manifestFile";return
 }
 Assert-History 41;Assert-CounselorState $false;$runtime=Assert-HostedRuntime
 $rendered=Get-RenderedSet;$combined=Get-CombinedRenderedSql $rendered
 Write-DryRunSql $combined
 Assert-History 41;Assert-CounselorState $false;$runtime=Assert-HostedRuntime
 $archiveRoot=Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups';New-Item -ItemType Directory -Path $archiveRoot -Force|Out-Null;$archiveDir=Join-Path $archiveRoot ("$projectRef-counselor-42-44-{0}" -f [guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $archiveDir|Out-Null
 $userSid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$systemSid=[Security.Principal.SecurityIdentifier]::new('S-1-5-18');$acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetAccessRuleProtection($true,$false);$inherit=[Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit
 foreach($sid in @($userSid,$systemSid)){$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::FullControl,$inherit,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow))};[IO.Directory]::SetAccessControl($archiveDir,$acl);$verified=[IO.Directory]::GetAccessControl($archiveDir,[Security.AccessControl.AccessControlSections]::Access);$rules=@($verified.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]));if(-not $verified.AreAccessRulesProtected -or $rules.Count -ne 2){throw 'Backup directory ACL verification failed.'};foreach($sid in @($userSid.Value,$systemSid.Value)){if(@($rules|Where-Object{$_.IdentityReference.Value -eq $sid -and -not $_.IsInherited -and $_.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and $_.FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl}).Count -ne 1){throw 'Backup directory ACL identity verification failed.'}}
 $archive=Join-Path $archiveDir 'counselor-pre-42.dump';Set-DbLogin $backupLogin $backupPassword;& pg_dump.exe -Fc --no-owner --no-acl --file=$archive --host=$pooler --port=$port --username=$backupLogin --dbname=$database;if($LASTEXITCODE -ne 0 -or -not(Test-Path $archive -PathType Leaf) -or (Get-Item $archive).Length -le 0){throw 'Secure backup failed.'}
 $listing=& pg_restore.exe --list $archive 2>$null;if($LASTEXITCODE -ne 0){throw 'Backup archive failed verification: pg_restore could not read the custom-format archive.'};try{Assert-CounselorBackupListing -Listing @($listing)}catch{throw 'Backup archive failed verification: required baseline tables are missing.'};$backupHash=(Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant();Write-Host "PASS: custom-format backup SHA-256 $backupHash."
 $workspace=Get-WorkspaceContract;$script:manifestFile=Join-Path $archiveDir 'manifest.json';$renderedFile=Join-Path $archiveDir 'counselor-migrations-42-44-rendered.sql'
 $manifest=New-Manifest $rendered $combined $workspace $archive $backupHash
 [IO.File]::WriteAllText($renderedFile,$combined,[Text.UTF8Encoding]::new($false));if((Get-FileHash $renderedFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.CombinedSqlSha256){throw 'Persisted rendered SQL checksum mismatch.'};Save-Manifest $manifest
 Write-Host "Reconciliation manifest: $script:manifestFile"
 Set-DbLogin $migrationLogin $ownerPassword
 try { Write-DeploySql $renderedFile } catch { Set-CounselorManifestProperty -Manifest $manifest -Name 'State' -Value 'TransactionFailed';Save-Manifest $manifest;throw }
 Set-CounselorManifestProperty -Manifest $manifest -Name 'State' -Value 'SqlCommitted';Set-CounselorManifestProperty -Manifest $manifest -Name 'SqlCommittedAtUtc' -Value ([DateTime]::UtcNow.ToString('o')) -RequireSame;Save-Manifest $manifest
 $null=Assert-CounselorState $true $manifest
 Invoke-ResolvePlan -schemaState 'EXACT' -manifest $manifest
 $null=Assert-CounselorState $true $manifest;Assert-History 44
 Write-Host "PASS: reconciled migrations 42-44 on development project $projectRef. Manifest: $script:manifestFile"
}finally{foreach($name in $savedNames){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')};if($ownerPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPtr)};if($backupPtr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPtr)};if($ownerCredential){$ownerCredential.Password.Dispose()};if($backupCredential){$backupCredential.Password.Dispose()};$ownerPassword=$null;$backupPassword=$null}
