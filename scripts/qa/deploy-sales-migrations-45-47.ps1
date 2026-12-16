[CmdletBinding()]
param(
  [switch]$PreflightOnly,
  [switch]$Deploy,
  [switch]$Resume,
  [switch]$VerifyOnly,
  [string]$ManifestPath
)

$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'counselor-migration-reconciliation.psm1') -Force

$projectRef = 'dvhunjdjfvowkbtmmvsf'
$hostName = 'aws-1-ap-southeast-1.pooler.supabase.com'
$port = 5432
$database = 'postgres'
$migrationLogin = "awfishub_owner.$projectRef"
$backupLogin = "postgres.$projectRef"
$allowedHistoricalRollbacks = @('20261212110000_assets','20261212130000_media')
$approvedHistoricalRollbackChecksums = @{
  '20261212110000_assets'='246ea5358c64fb90112868fe7c9cea0f6119d69f0448c9d4f19c4f5b1a2bd6ec'
  '20261212130000_media'='0acbdbaba340d0b42620c542f35e7b938ef29dcefb4eb18d83bdff4698728db7'
}
$migrationPins = @(
  [pscustomobject]@{ Name='20261225100000_sales_batch1'; Hash='dffe170b1bd0a7e5a22b9ba4a3e3ff7bd4b5404b5728e148eeb0d9553caa1b43' },
  [pscustomobject]@{ Name='20261226100000_sales_batch2_commercial'; Hash='572de5ac7dce1f1fb815d8716c1448e19ee395ce64d064d993b8d663c4e19937' },
  [pscustomobject]@{ Name='20261227100000_sales_batch3_targets_analytics'; Hash='3f961b38b758b31bf35a37b2f18c51a01029f964acdf5a8ce17f08a21a4132f6' }
)
$newBatch1Tables = @('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory')
$newBatch2Tables = @('SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage')
$newBatch3Tables = @('SalesCommercialTarget')
$salesTables = @($newBatch1Tables + $newBatch2Tables + $newBatch3Tables)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$migrationDirs = @(Get-ChildItem -LiteralPath (Join-Path $root 'prisma/migrations') -Directory | Where-Object { $_.Name -match '^\d{14}_.+' } | Sort-Object Name)
$migrationSources = @()
$ownerCredential = $null; $backupCredential = $null
$ownerPointer = [IntPtr]::Zero; $backupPointer = [IntPtr]::Zero
$ownerPassword = $null; $backupPassword = $null
$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_QUERY_ENGINE_LIBRARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$savedEnvironment = @{}
foreach ($name in $savedNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }

if (@(@($PreflightOnly,$Deploy,$Resume,$VerifyOnly) | Where-Object { $_ }).Count -ne 1) { throw 'Choose exactly one mode: -PreflightOnly, -Deploy, -Resume, or -VerifyOnly.' }
if (($Resume -or $VerifyOnly) -and -not $ManifestPath) { throw 'Resume and final verification require the exact backup manifest path.' }
if ($Deploy -and -not $ManifestPath) { throw 'Deploy requires a new manifest path under the restricted Sales backup directory.' }
if ((Get-Location).Path -cne $root) { throw 'Run from the AWfisHub repository root.' }
if ($migrationDirs.Count -ne 47) { throw "Expected exactly 47 migration sources; found $($migrationDirs.Count)." }
foreach ($directory in $migrationDirs) {
  $sqlPath = Join-Path $directory.FullName 'migration.sql'
  if (-not (Test-Path -LiteralPath $sqlPath -PathType Leaf)) { throw "Missing migration source: $($directory.Name)." }
  $hash = (Get-FileHash -LiteralPath $sqlPath -Algorithm SHA256).Hash.ToLowerInvariant()
  $migrationSources += [pscustomobject]@{ Name=$directory.Name; Hash=$hash; Path=$sqlPath }
}
for ($index=0; $index -lt $migrationPins.Count; $index++) {
  $pin = $migrationPins[$index]; $source = $migrationSources[44 + $index]
  if ($source.Name -cne $pin.Name -or $source.Hash -cne $pin.Hash) { throw "Reviewed original migration source/checksum mismatch: $($pin.Name)." }
  $sql = [IO.File]::ReadAllText($source.Path)
  if ($sql -match '(?i)awfishub_t_app|awfishub_runtime') { throw "Migration $($pin.Name) contains an environment-specific runtime login." }
  if ($sql -notmatch 'awfishub_app' -or [regex]::Matches($sql,'(?m)^BEGIN;\s*$').Count -ne 1 -or [regex]::Matches($sql,'(?m)^COMMIT;\s*$').Count -ne 1) { throw "Migration $($pin.Name) lacks the shared app role or its reviewed transaction envelope." }
}
if (($migrationDirs | Select-Object -Last 3 -ExpandProperty Name) -join ',' -cne ($migrationPins.Name -join ',')) { throw 'Migrations 45–47 are not the final three ordered repository sources.' }
foreach ($command in @('psql.exe','pg_dump.exe','pg_restore.exe','node.exe')) { if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "Required command unavailable: $command." } }
foreach ($engine in @('node_modules/@prisma/engines/schema-engine-windows.exe')) { if (-not (Test-Path -LiteralPath (Join-Path $root $engine) -PathType Leaf)) { throw "Required native Prisma engine is missing: $engine." } }

function Get-SourceRows { return @($migrationSources | ForEach-Object { [pscustomobject]@{ Name=$_.Name; Hash=$_.Hash } }) }
function ConvertTo-ConnectionUrl([string]$login,[string]$password) {
  return ('postgresql://{0}:{1}@{2}:{3}/{4}?schema=public&sslmode=require' -f [Uri]::EscapeDataString($login),[Uri]::EscapeDataString($password),$hostName,$port,$database)
}
function Set-DatabaseLogin([string]$login,[string]$password) {
  $env:PGHOST=$hostName; $env:PGPORT=[string]$port; $env:PGDATABASE=$database; $env:PGUSER=$login; $env:PGPASSWORD=$password; $env:PGSSLMODE='require'
}
function Invoke-SalesSql([string]$Query) {
  $output = $Query | & psql.exe -X -qAt -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw "Hosted Sales SQL verification failed (psql exit $LASTEXITCODE)." }
  return [string]::Join([Environment]::NewLine,[string[]]@($output)).Trim()
}
function Invoke-SalesJson([string]$Query) {
  $raw = Invoke-SalesSql $Query
  if ([string]::IsNullOrWhiteSpace($raw)) { throw 'Hosted Sales verification returned empty JSON.' }
  try { return ($raw | ConvertFrom-Json -ErrorAction Stop) } catch { throw 'Hosted Sales verification returned malformed JSON.' }
}
function Invoke-SalesSqlFile([string]$SqlText,[string]$Label) {
  $tempPath = Join-Path ([IO.Path]::GetTempPath()) ("awfishub-sales-$Label-{0}.sql" -f [guid]::NewGuid().ToString('N'))
  try {
    [IO.File]::WriteAllText($tempPath,$SqlText,[Text.UTF8Encoding]::new($false))
    & psql.exe -X -q -v ON_ERROR_STOP=1 -f $tempPath
    Assert-CounselorTransactionExit $LASTEXITCODE
  } finally { if (Test-Path -LiteralPath $tempPath -PathType Leaf) { Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue } }
}
function Assert-TargetIdentity {
  $identitySql = @'
SELECT current_database() || '|' || current_user || '|' || coalesce(inet_server_port()::text,'MISSING') || '|' ||
       coalesce((SELECT "environment" FROM public."DeploymentEnvironment" WHERE "id"=1),'MISSING') || '|' ||
       coalesce((SELECT "projectRef" FROM public."DeploymentEnvironment" WHERE "id"=1),'MISSING') || '|' ||
       has_schema_privilege(current_user,'public','CREATE')::text;
'@
  $parts = (Invoke-SalesSql $identitySql).Split('|')
  $expected = @('postgres','awfishub_owner','5432','development',$projectRef,'true')
  if ($parts.Count -ne $expected.Count) { throw 'Connected database identity did not match the allowlisted project contract.' }
  for ($i=0; $i -lt $expected.Count; $i++) { if ($parts[$i] -cne $expected[$i]) { throw "Connected database identity failed the $(@('database','role','port','environment','project reference','schema privilege')[$i]) contract." } }
  Write-Host "PASS: connected target is development project $projectRef."
}
function Read-SalesHistory {
  $unresolved = [int](Invoke-SalesSql 'SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;')
  $historySql = @'
SELECT migration_name || chr(9) || coalesce(checksum,'') || chr(9) ||
       CASE WHEN finished_at IS NOT NULL AND rolled_back_at IS NOT NULL THEN 'INVALID'
            WHEN finished_at IS NOT NULL THEN 'SUCCESS'
            WHEN rolled_back_at IS NOT NULL THEN 'ROLLED_BACK'
            ELSE 'UNRESOLVED' END
FROM public."_prisma_migrations" ORDER BY migration_name, started_at;
'@
  $rows = @(ConvertFrom-CounselorMigrationHistoryText -Text (Invoke-SalesSql $historySql))
  if ($unresolved -ne @($rows | Where-Object { -not $_.Finished -and -not $_.RolledBack }).Count) { throw 'SQL unresolved-row count disagrees with PowerShell history classification.' }
  return $rows
}
function Assert-SalesHistory([int]$ExpectedSuccessful) {
  $rows = @(Read-SalesHistory)
  $history = Assert-CounselorMigrationHistory -Rows $rows -ExpectedSources (Get-SourceRows) -AllowedRollbacks $allowedHistoricalRollbacks -ExpectedSuccessfulCount $ExpectedSuccessful
  Assert-SalesHistoricalRollbacks $rows
  Write-Host "PASS: $ExpectedSuccessful successful migration checksums, zero unresolved rows, exactly the two approved historical rollbacks."
  return $history
}
function Assert-SalesHistoricalRollbacks([array]$Rows) {
  $rollbackRows = @($Rows | Where-Object { $_.RolledBack -eq $true })
  if ($rollbackRows.Count -ne $approvedHistoricalRollbackChecksums.Count) { throw 'Historical rollback record count differs from the two approved rows.' }
  foreach ($rollback in $rollbackRows) {
    if (-not $approvedHistoricalRollbackChecksums.ContainsKey($rollback.Name)) { throw "Unexpected historical rollback record: $($rollback.Name)." }
    if ($rollback.Checksum -notmatch '^[0-9a-fA-F]{64}$' -or $rollback.Checksum.ToLowerInvariant() -cne $approvedHistoricalRollbackChecksums[$rollback.Name]) { throw "Historical rollback checksum differs from its approved historical checksum: $($rollback.Name)." }
  }
}
function Get-HostedRuntime {
  $query = @'
SELECT json_build_object('role_name','awfishub_runtime','role_exists',r.oid IS NOT NULL,
 'can_login',coalesce((SELECT rolcanlogin FROM pg_roles WHERE rolname='awfishub_runtime'),false),
 'inherits',coalesce((SELECT rolinherit FROM pg_roles WHERE rolname='awfishub_runtime'),false),
 'is_superuser',coalesce((SELECT rolsuper FROM pg_roles WHERE rolname='awfishub_runtime'),false),
 'bypass_rls',coalesce((SELECT rolbypassrls FROM pg_roles WHERE rolname='awfishub_runtime'),false),
 'member_of_app',CASE WHEN to_regrole('awfishub_runtime') IS NULL OR to_regrole('awfishub_app') IS NULL THEN false ELSE pg_has_role(to_regrole('awfishub_runtime'),to_regrole('awfishub_app'),'MEMBER') END)::text
FROM (SELECT to_regrole('awfishub_runtime') AS oid) r;
'@
  $role = Invoke-SalesJson $query
  Assert-CounselorHostedRuntime $role
  return $role
}
function Get-LegacySnapshot {
  $query = @'
SELECT json_build_object(
 'leadCount',(SELECT count(*)::int FROM public."SalesLead"),
 'leadDigest',(SELECT md5(coalesce(string_agg((to_jsonb(l)-ARRAY['pillar','salesAccountId','salesContactId','qualificationNotes','decisionProcess','expectedCloseAt','estimatedDealAmount','currency']::text[])::text,E'\n' ORDER BY l."id"),'')) FROM public."SalesLead" l),
 'followupCount',(SELECT count(*)::int FROM public."SalesFollowup"),
 'followupDigest',(SELECT md5(coalesce(string_agg((to_jsonb(f)-ARRAY['status','completedAt','cancelledAt']::text[])::text,E'\n' ORDER BY f."id"),'')) FROM public."SalesFollowup" f),
 'collegeCount',(SELECT count(*)::int FROM public."College"),
 'collegeDigest',(SELECT md5(coalesce(string_agg((to_jsonb(c)-'salesAccountId')::text,E'\n' ORDER BY c."id"),'')) FROM public."College" c),
 'collegeContactCount',(SELECT count(*)::int FROM public."CollegeContact"),
 'collegeContactDigest',(SELECT md5(coalesce(string_agg(to_jsonb(cc)::text,E'\n' ORDER BY cc."id"),'')) FROM public."CollegeContact" cc),
 'salesPermissionFingerprint',md5(coalesce((SELECT string_agg(r."code"||'|'||p."code"||'|'||rp."scope",E'\n' ORDER BY r."code",p."code",rp."scope") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code" IN ('FOUNDER','SALES_DIRECTOR','SALES_EMPLOYEE') AND p."code" LIKE 'sales.%'),'')),
 'workspacePermissionFingerprint',md5(coalesce((SELECT string_agg(r."code"||'|'||p."code"||'|'||rp."scope",E'\n' ORDER BY r."code",p."code",rp."scope") FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId"),'')),
 'legacyRlsFingerprint',md5(coalesce((SELECT string_agg(c.relname||'|'||c.relrowsecurity::text||'|'||coalesce(p.policy_text,''),E'\n' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN LATERAL (SELECT string_agg(pol.policyname||'|'||array_to_string(pol.roles,',')||'|'||coalesce(pol.qual,'')||'|'||coalesce(pol.with_check,''),E'\n' ORDER BY pol.policyname) AS policy_text FROM pg_policies pol WHERE pol.schemaname='public' AND pol.tablename=c.relname) p ON true WHERE n.nspname='public' AND c.relname IN ('SalesLead','SalesFollowup','College','CollegeContact')),''))
)::text;
'@
  return Invoke-SalesJson $query
}
function Assert-SnapshotEqual($Expected,$Actual) {
  foreach ($key in @('leadCount','leadDigest','followupCount','followupDigest','collegeCount','collegeDigest','collegeContactCount','collegeContactDigest','salesPermissionFingerprint','workspacePermissionFingerprint','legacyRlsFingerprint')) {
    if ([string]$Expected.$key -cne [string]$Actual.$key) { throw "Hosted legacy data or permission contract changed: $key." }
  }
}
function Get-SalesSchemaState([int]$SuccessfulCount) {
  $expectedTables = @()
  if ($SuccessfulCount -ge 45) { $expectedTables += $newBatch1Tables }
  if ($SuccessfulCount -ge 46) { $expectedTables += $newBatch2Tables }
  if ($SuccessfulCount -ge 47) { $expectedTables += $newBatch3Tables }
  $namesSql = "'" + ($expectedTables -join "','") + "'"
  $catalogQuery = @"
SELECT json_build_object('tables',(SELECT coalesce(array_agg(c.relname ORDER BY c.relname),'{}') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ($namesSql)))::text;
"@
  if ($SuccessfulCount -eq 44) { return Invoke-SalesJson $catalogQuery }
  $appendOnly = @()
  if ($SuccessfulCount -ge 45) { $appendOnly += @('SalesLeadStageHistory') }
  if ($SuccessfulCount -ge 46) { $appendOnly += @('SalesFollowupEvent','SalesDealClosure') }
  $appendOnlySql = @($appendOnly | ForEach-Object { "NOT has_table_privilege('awfishub_app','public." + '"' + $_ + '"' + "','UPDATE') AND NOT has_table_privilege('awfishub_app','public." + '"' + $_ + '"' + "','DELETE')" }) -join ' AND '
  $quoteTriggerSql = if ($SuccessfulCount -ge 46) { "(SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgname IN ('SalesQuoteVersion_immutable','SalesQuoteLineItem_immutable'))" } else { '0' }
  $quoteFunctionSql = if ($SuccessfulCount -ge 46) { "(SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='sales_quote_immutable_guard' AND NOT p.prosecdef AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))" } else { '0' }
  $targetNumericSql = if ($SuccessfulCount -ge 47) { "(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='SalesCommercialTarget' AND column_name='targetValue' AND data_type='numeric' AND numeric_precision=19 AND numeric_scale=4)" } else { '0' }
  $targetUniqueSql = if ($SuccessfulCount -ge 47) { "(SELECT count(*)::int FROM pg_constraint WHERE connamespace='public'::regnamespace AND conrelid='public." + '"SalesCommercialTarget"' + "'::regclass AND contype='u' AND pg_get_constraintdef(oid) LIKE '%employeeId%periodYear%periodMonth%pillar%currency%')" } else { '0' }
  $integritySql = ''
  if ($SuccessfulCount -ge 45) {
    $integritySql = @'
 , 'unlinkedColleges',(SELECT count(*)::int FROM public."College" WHERE "salesAccountId" IS NULL),
 'unbridgedCollegeContacts',(SELECT count(*)::int FROM public."CollegeContact" cc LEFT JOIN public."SalesContact" sc ON sc."collegeContactId"=cc."id" WHERE sc."id" IS NULL),
 'leadsWithoutStageHistory',(SELECT count(*)::int FROM public."SalesLead" l WHERE NOT EXISTS(SELECT 1 FROM public."SalesLeadStageHistory" h WHERE h."leadId"=l."id"))
'@
  }
  $query = @"
SELECT json_build_object(
 'tables',(SELECT coalesce(array_agg(c.relname ORDER BY c.relname),'{}') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ($namesSql)),
 'rlsCount',(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ($namesSql) AND c.relrowsecurity),
 'policyCount',(SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename IN ($namesSql)),
 'appPolicyCount',(SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename IN ($namesSql) AND roles @> ARRAY['awfishub_app']::name[]),
 'appReadInsert',(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ($namesSql) AND has_table_privilege('awfishub_app',c.oid,'SELECT') AND has_table_privilege('awfishub_app',c.oid,'INSERT')),
 'appNoDelete',(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ($namesSql) AND NOT has_table_privilege('awfishub_app',c.oid,'DELETE')),
 'noDataApi',(SELECT NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN pg_roles r WHERE n.nspname='public' AND c.relname IN ($namesSql) AND r.rolname IN ('anon','authenticated','service_role') AND (has_table_privilege(r.rolname,c.oid,'SELECT') OR has_table_privilege(r.rolname,c.oid,'INSERT') OR has_table_privilege(r.rolname,c.oid,'UPDATE') OR has_table_privilege(r.rolname,c.oid,'DELETE')))),
 'appendOnly',($appendOnlySql),
 'runtimeRead',(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ($namesSql) AND has_table_privilege('awfishub_runtime',c.oid,'SELECT')),
 'quoteTriggers',$quoteTriggerSql,
 'quoteFunctionSafe',$quoteFunctionSql,
 'targetNumeric',$targetNumericSql,
 'targetUnique',$targetUniqueSql
$integritySql
)::text;
"@
  return Invoke-SalesJson $query
}
function Assert-SalesSchema([int]$SuccessfulCount,$Snapshot) {
  $state = Get-SalesSchemaState $SuccessfulCount
  $expectedTables = @()
  $expectedPolicyCount = 0
  if ($SuccessfulCount -ge 45) { $expectedTables += $newBatch1Tables; $expectedPolicyCount += 5 }
  if ($SuccessfulCount -ge 46) { $expectedTables += $newBatch2Tables; $expectedPolicyCount += 6 }
  if ($SuccessfulCount -ge 47) { $expectedTables += $newBatch3Tables; $expectedPolicyCount += 1 }
  if (@($state.tables).Count -ne $expectedTables.Count -or (@($state.tables | Sort-Object) -join ',') -cne (@($expectedTables | Sort-Object) -join ',')) { throw 'Hosted Sales table set does not match its successful migration prefix.' }
  if ($SuccessfulCount -eq 44) { return $state }
  if ([int]$state.rlsCount -ne $expectedTables.Count -or [int]$state.policyCount -ne $expectedPolicyCount -or [int]$state.appPolicyCount -ne $expectedPolicyCount) { throw 'Hosted Sales RLS or shared-app policies do not match the migration prefix.' }
  if ([int]$state.appReadInsert -ne $expectedTables.Count -or [int]$state.appNoDelete -ne $expectedTables.Count -or -not $state.noDataApi -or -not $state.appendOnly) { throw 'Hosted Sales application grants, append-only history, or Data API revokes differ from the reviewed contract.' }
  if ([int]$state.runtimeRead -ne $expectedTables.Count) { throw 'The hosted restricted runtime cannot read every Sales table.' }
  if ($SuccessfulCount -ge 46 -and ([int]$state.quoteTriggers -ne 2 -or [int]$state.quoteFunctionSafe -ne 1)) { throw 'Hosted quote immutability triggers or invoker/function grants are invalid.' }
  if ($SuccessfulCount -ge 47 -and ([int]$state.targetNumeric -ne 1 -or [int]$state.targetUnique -ne 1)) { throw 'Hosted monthly Decimal target precision or unique scope is invalid.' }
  if ($SuccessfulCount -ge 45 -and ([int]$state.unlinkedColleges -ne 0 -or [int]$state.unbridgedCollegeContacts -ne 0 -or [int]$state.leadsWithoutStageHistory -ne 0)) { throw 'Hosted exact College/contact links or Sales stage history are incomplete.' }
  if ($Snapshot) { Assert-SnapshotEqual $Snapshot (Get-LegacySnapshot) }
  return $state
}
function Get-RollbackSql {
  $parts = [System.Collections.Generic.List[string]]::new()
  foreach ($source in ($migrationSources | Select-Object -Last 3)) {
    $lines = @([IO.File]::ReadAllLines($source.Path))
    if ($lines.Count -lt 3 -or $lines[0].Trim() -cne 'BEGIN;' -or $lines[-1].Trim() -cne 'COMMIT;') { throw "Migration $($source.Name) has unexpected transaction boundaries." }
    $body = [string]::Join([Environment]::NewLine,@($lines | Select-Object -Skip 1 -First ($lines.Count - 2)))
    if ($body -match '(?m)^BEGIN;\s*$|(?m)^COMMIT;\s*$') { throw "Migration $($source.Name) contains nested transaction boundaries." }
    $parts.Add($body)
  }
  return ('BEGIN;' + [Environment]::NewLine + ($parts -join [Environment]::NewLine) + [Environment]::NewLine + 'ROLLBACK;' + [Environment]::NewLine)
}
function Assert-ProjectScopedManifestPath([string]$Path,[switch]$MustNotExist) {
  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\supabase-backups'
  $fullPath = [IO.Path]::GetFullPath($Path); $fullRoot = [IO.Path]::GetFullPath($backupRoot).TrimEnd('\') + '\'
  if (-not $fullPath.StartsWith($fullRoot,[StringComparison]::OrdinalIgnoreCase)) { throw 'Manifest and backup artifacts must stay under the protected local Supabase backup directory.' }
  if ((Split-Path -Leaf $fullPath) -cne 'manifest.json') { throw 'Deployment manifest file must be named manifest.json.' }
  $parent = Split-Path -Parent $fullPath; $leaf = Split-Path -Leaf $parent
  if ($leaf -notmatch ('^' + [regex]::Escape($projectRef) + '-sales-45-47-[0-9a-f]{32}$')) { throw 'Manifest directory must include the project ref and a unique GUID run id.' }
  if ($MustNotExist -and (Test-Path -LiteralPath $fullPath)) { throw 'New deployment manifest path already exists.' }
  return [pscustomobject]@{ Path=$fullPath; Directory=$parent; Root=$backupRoot }
}
function New-RestrictedBackupDirectory([string]$Directory,[string]$Root) {
  New-Item -ItemType Directory -Path $Root -Force | Out-Null
  New-Item -ItemType Directory -Path $Directory -ErrorAction Stop | Out-Null
  $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $acl = [Security.AccessControl.DirectorySecurity]::new(); $acl.SetAccessRuleProtection($true,$false)
  $inherit = [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit
  foreach ($sid in @($userSid,$systemSid)) { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::FullControl,$inherit,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)) }
  [IO.Directory]::SetAccessControl($Directory,$acl)
  $check = [IO.Directory]::GetAccessControl($Directory,[Security.AccessControl.AccessControlSections]::Access)
  $rules = @($check.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  if (-not $check.AreAccessRulesProtected -or $rules.Count -ne 2) { throw 'Restricted backup directory ACL verification failed.' }
  foreach ($sid in @($userSid.Value,$systemSid.Value)) { if (@($rules | Where-Object { $_.IdentityReference.Value -eq $sid -and -not $_.IsInherited -and $_.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and $_.FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl }).Count -ne 1) { throw 'Backup directory ACL identity verification failed.' } }
}
function Save-SalesManifest($Manifest) { Save-CounselorManifestAtomic -Path $script:manifestFile -Manifest $Manifest }
function Assert-SalesManifest($Manifest) {
  if ($Manifest.ProjectRef -cne $projectRef -or $Manifest.ExpectedBaselineSuccessfulMigrations -ne 44 -or $Manifest.ExpectedSuccessfulMigrations -ne 47) { throw 'Sales deployment manifest project or migration target mismatch.' }
  if ((Get-CounselorManifestDigest $Manifest) -cne $Manifest.ManifestSha256) { throw 'Sales deployment manifest digest mismatch.' }
  $manifestRollbacks = @($Manifest.AllowedHistoricalRollbacks | Sort-Object)
  $expectedRollbacks = @($allowedHistoricalRollbacks | Sort-Object)
  if (@(Compare-Object -ReferenceObject $expectedRollbacks -DifferenceObject $manifestRollbacks).Count) { throw 'Sales deployment manifest historical rollback allowlist mismatch.' }
  foreach ($rollbackName in $allowedHistoricalRollbacks) {
    $rollbackProperty = $Manifest.HistoricalRollbackChecksums.PSObject.Properties[$rollbackName]
    if (-not $rollbackProperty -or [string]$rollbackProperty.Value -cne $approvedHistoricalRollbackChecksums[$rollbackName]) { throw "Sales deployment manifest historical checksum mismatch: $rollbackName." }
  }
  if (@($Manifest.Migrations).Count -ne 3) { throw 'Sales deployment manifest migration count is invalid.' }
  for ($i=0; $i -lt 3; $i++) { if ($Manifest.Migrations[$i].Name -cne $migrationPins[$i].Name -or $Manifest.Migrations[$i].OriginalSha256 -cne $migrationPins[$i].Hash) { throw "Sales deployment manifest checksum mismatch: $($migrationPins[$i].Name)." } }
  if (-not $script:manifestFile) { throw 'Sales deployment manifest path was not bound before artifact verification.' }
  $expectedBackup = Join-Path (Split-Path -Parent $script:manifestFile) 'sales-pre-45-47.dump'
  if ([IO.Path]::GetFullPath($Manifest.BackupPath) -cne [IO.Path]::GetFullPath($expectedBackup)) { throw 'Backup archive is not the backup in this protected deployment run directory.' }
  if ((Get-CounselorSha256Text (Get-RollbackSql)) -cne $Manifest.RollbackSqlSha256) { throw 'Rollback-only SQL checksum differs from the deployment manifest.' }
  if (-not (Test-Path -LiteralPath $Manifest.BackupPath -PathType Leaf) -or (Get-FileHash -LiteralPath $Manifest.BackupPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Manifest.BackupSha256) { throw 'Verified pre-deployment backup is missing or its checksum changed.' }
  $listing = @(& pg_restore.exe --list $Manifest.BackupPath 2>$null)
  if ($LASTEXITCODE -ne 0 -or -not ($listing -match 'TABLE public _prisma_migrations') -or -not ($listing -match 'TABLE public SalesLead') -or -not ($listing -match 'TABLE public College')) { throw 'Backup archive failed the Sales baseline table-list verification.' }
}
function Get-SalesManifest([string]$Path) {
  $resolved = (Resolve-Path -LiteralPath $Path -ErrorAction Stop).Path
  $null = Assert-ProjectScopedManifestPath $resolved
  try { $manifest = Get-Content -LiteralPath $resolved -Raw | ConvertFrom-Json -ErrorAction Stop } catch { throw 'Sales deployment manifest JSON is invalid.' }
  $script:manifestFile = $resolved
  Assert-SalesManifest $manifest
  return $manifest
}
function Invoke-PrismaDeploy($Manifest) {
  $Manifest.State = 'Deploying'; $Manifest.LastAttemptStartedAtUtc = [DateTime]::UtcNow.ToString('o'); Save-SalesManifest $Manifest
  $env:DATABASE_URL = ConvertTo-ConnectionUrl $migrationLogin $ownerPassword
  $env:DIRECT_URL = $env:DATABASE_URL
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path $root 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'
  & node.exe 'node_modules/prisma/build/index.js' migrate deploy --schema 'prisma/schema.prisma'
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    $Manifest.State = 'PrismaDeployFailed'; $Manifest.LastPrismaExitCode = $exitCode; $Manifest.LastFailureAtUtc = [DateTime]::UtcNow.ToString('o'); Save-SalesManifest $Manifest
    throw "Prisma migrate deploy failed (exit $exitCode). Preserve the manifest and backup; inspect unresolved rows before -Resume."
  }
  $Manifest.State = 'PrismaDeployReturned'; $Manifest.LastPrismaExitCode = 0; Save-SalesManifest $Manifest
  $null = Assert-SalesHistory 47
  $null = Assert-SalesSchema 47 $Manifest.BaselineSnapshot
  $Manifest.State = 'Completed'; $Manifest.CompletedAtUtc = [DateTime]::UtcNow.ToString('o'); Save-SalesManifest $Manifest
  Write-Host "PASS: hosted Sales migrations 45-47 deployed and verified for $projectRef."
  Write-Host "Backup: $($Manifest.BackupPath)"
  Write-Host "Manifest: $script:manifestFile"
}

$ownerLoginForCredential = $migrationLogin
if ($PreflightOnly -or $VerifyOnly) { $ownerCredential = Get-Credential -UserName $migrationLogin -Message "Read-only verification identity for development project $projectRef" }
elseif ($Deploy) {
  if ((Read-Host "Type DEPLOY-SALES-45-47-$projectRef to authorize this hosted development write") -cne "DEPLOY-SALES-45-47-$projectRef") { throw 'Deployment authorization did not match; no connection opened.' }
  if ((Read-Host 'Confirm an independently verified restore point by typing RESTORE-POINT-VERIFIED') -cne 'RESTORE-POINT-VERIFIED') { throw 'Restore-point confirmation did not match; no connection opened.' }
  $ownerCredential = Get-Credential -UserName $migrationLogin -Message "Project-scoped migration identity for $projectRef"
  $backupCredential = Get-Credential -UserName $backupLogin -Message "Backup-only identity for $projectRef"
}
elseif ($Resume) {
  if ((Read-Host "Type RESUME-SALES-45-47-$projectRef to authorize normal Prisma migration recovery") -cne "RESUME-SALES-45-47-$projectRef") { throw 'Resume authorization did not match; no connection opened.' }
  $ownerCredential = Get-Credential -UserName $migrationLogin -Message "Project-scoped migration identity for $projectRef"
}
if (-not $ownerCredential -or $ownerCredential.UserName -cne $migrationLogin) { throw 'Exact project-scoped migration identity required.' }
if ($Deploy -and (-not $backupCredential -or $backupCredential.UserName -cne $backupLogin)) { throw 'Exact project-scoped backup identity required.' }

try {
  $ownerPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPointer)
  if ($backupCredential) { $backupPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password); $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPointer) }
  Set-DatabaseLogin $migrationLogin $ownerPassword
  Assert-TargetIdentity
  $runtime = Get-HostedRuntime

  if ($PreflightOnly) {
    $null = Assert-SalesHistory 44
    $snapshot = Get-LegacySnapshot
    $null = Assert-SalesSchema 44 $snapshot
    $rollbackSql = Get-RollbackSql
    Invoke-SalesSqlFile $rollbackSql 'sales45-47-rollback-preflight'
    $null = Assert-SalesHistory 44
    Assert-SnapshotEqual $snapshot (Get-LegacySnapshot)
    $null = Assert-SalesSchema 44 $snapshot
    Write-Host 'PASS: exact hosted 44-migration baseline, two approved rollback rows, zero unresolved rows, restricted runtime and Sales sources verified.'
    Write-Host 'PASS: Migrations 45-47 executed together in one rollback-only PostgreSQL transaction; schema and legacy data remained unchanged.'
    return
  }

  if ($Deploy) {
    $manifestLocation = Assert-ProjectScopedManifestPath $ManifestPath -MustNotExist
    New-RestrictedBackupDirectory $manifestLocation.Directory $manifestLocation.Root
    $script:manifestFile = $manifestLocation.Path
    $null = Assert-SalesHistory 44
    $baselineSnapshot = Get-LegacySnapshot
    $null = Assert-SalesSchema 44 $baselineSnapshot
    Invoke-SalesSqlFile (Get-RollbackSql) 'sales45-47-deploy-preflight'
    $null = Assert-SalesHistory 44
    Assert-SnapshotEqual $baselineSnapshot (Get-LegacySnapshot)
    $null = Assert-SalesSchema 44 $baselineSnapshot

    $backupFile = Join-Path $manifestLocation.Directory 'sales-pre-45-47.dump'
    Set-DatabaseLogin $backupLogin $backupPassword
    & pg_dump.exe -Fc --no-owner --no-acl "--file=$backupFile" --host=$hostName --port=$port --username=$backupLogin --dbname=$database
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backupFile -PathType Leaf) -or (Get-Item -LiteralPath $backupFile).Length -le 0) { throw 'Pre-deployment Sales backup failed.' }
    $backupHash = (Get-FileHash -LiteralPath $backupFile -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-DatabaseLogin $migrationLogin $ownerPassword
    $listing = @(& pg_restore.exe --list $backupFile 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not ($listing -match 'TABLE public _prisma_migrations') -or -not ($listing -match 'TABLE public SalesLead') -or -not ($listing -match 'TABLE public College')) { throw 'Pre-deployment backup is unreadable or lacks required baseline tables.' }
    $manifest = [ordered]@{
      Version=1; ProjectRef=$projectRef; State='BackupVerified'; CreatedAtUtc=[DateTime]::UtcNow.ToString('o')
      ExpectedBaselineSuccessfulMigrations=44; ExpectedSuccessfulMigrations=47; AllowedHistoricalRollbacks=@($allowedHistoricalRollbacks); HistoricalRollbackChecksums=[ordered]@{ '20261212110000_assets'=$approvedHistoricalRollbackChecksums['20261212110000_assets']; '20261212130000_media'=$approvedHistoricalRollbackChecksums['20261212130000_media'] }
      Migrations=@($migrationPins | ForEach-Object { [ordered]@{ Name=$_.Name; OriginalSha256=$_.Hash } })
      BaselineSnapshot=$baselineSnapshot; RollbackSqlSha256=(Get-CounselorSha256Text (Get-RollbackSql))
      BackupPath=$backupFile; BackupSha256=$backupHash; RegisteredMigrationNames=@()
    }
    $script:manifestFile = $manifestLocation.Path
    Save-SalesManifest $manifest
    if ((Get-FileHash -LiteralPath $backupFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.BackupSha256) { throw 'Backup checksum changed before deployment.' }
    Assert-SalesManifest ($manifest | ConvertTo-Json -Depth 20 | ConvertFrom-Json)
    $nowSnapshot = Get-LegacySnapshot
    Assert-SnapshotEqual $baselineSnapshot $nowSnapshot
    $null = Assert-SalesHistory 44
    Invoke-PrismaDeploy $manifest
    return
  }

  $manifest = Get-SalesManifest $ManifestPath
  if ($VerifyOnly) {
    if ($manifest.State -notin @('PrismaDeployReturned','Completed','PrismaDeployFailed','Deploying')) { throw "Manifest state $($manifest.State) is not eligible for final verification." }
    $null = Assert-SalesHistory 47
    $null = Assert-SalesSchema 47 $manifest.BaselineSnapshot
    $manifest.State = 'Completed'; if (-not $manifest.CompletedAtUtc) { $manifest.CompletedAtUtc = [DateTime]::UtcNow.ToString('o') }; Save-SalesManifest $manifest
    Write-Host 'PASS: read-only final Sales hosted migration and data/security verification completed.'
    return
  }

  if ($Resume) {
    if ($manifest.State -notin @('PrismaDeployFailed','Deploying','PrismaDeployReturned','BackupVerified')) { throw "Manifest state $($manifest.State) is not eligible for recovery." }
    $rows = @(Read-SalesHistory); $successful = @($rows | Where-Object { $_.Finished -and -not $_.RolledBack })
    if ($successful.Count -lt 44 -or $successful.Count -gt 47) { throw 'Resume requires a migration success prefix from 44 through 47.' }
    $null = Assert-SalesHistory $successful.Count
    if ($successful.Count -lt 47) {
      $snapshot = Get-LegacySnapshot; Assert-SnapshotEqual $manifest.BaselineSnapshot $snapshot
      $null = Assert-SalesSchema $successful.Count $manifest.BaselineSnapshot
      Invoke-PrismaDeploy $manifest
    } else {
      $null = Assert-SalesSchema 47 $manifest.BaselineSnapshot
      $manifest.State='Completed'; $manifest.CompletedAtUtc=[DateTime]::UtcNow.ToString('o'); Save-SalesManifest $manifest
      Write-Host 'PASS: Migration 47 is already successful; no migration was reapplied.'
    }
    return
  }
} finally {
  foreach ($name in $savedNames) { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],'Process') }
  if ($ownerPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPointer) }
  if ($backupPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPointer) }
  if ($ownerCredential -and $ownerCredential.Password) { $ownerCredential.Password.Dispose() }
  if ($backupCredential -and $backupCredential.Password) { $backupCredential.Password.Dispose() }
  $ownerPassword=$null; $backupPassword=$null; $ownerCredential=$null; $backupCredential=$null
}
