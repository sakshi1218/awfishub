[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$dbName = 'awfishub_trainer_batch3_validation_v2'
$ownerName = 'awfishub_dev'
$runtimeName = 'awfishub_t_app'
$probeDbName = 'awf_hba_probe_' + [guid]::NewGuid().ToString('N')
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -cne $root) { throw 'Run this script from the AWfisHub repository root.' }

$migrationDirs = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | Where-Object { $_.Name -match '^\d{14}_.+' } | Sort-Object Name)
if ($migrationDirs.Count -ne 41) { throw "Expected 41 local migration sources; found $($migrationDirs.Count)." }
$prismaVersion = (Get-Content -Raw -LiteralPath 'node_modules/@prisma/client/package.json' | ConvertFrom-Json).version
if ($prismaVersion -ne '6.19.3') { throw "Expected Prisma Client 6.19.3; found $prismaVersion." }
$queryEngine = Join-Path $root 'node_modules/.prisma/client/query_engine-windows.dll.node'
if (-not (Test-Path -LiteralPath $queryEngine)) { throw 'The generated Windows Prisma query engine is missing.' }
foreach ($commandName in @('psql.exe','node.exe')) {
  if (-not (Get-Command $commandName -ErrorAction SilentlyContinue)) { throw "Required local command is unavailable: $commandName" }
}

$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGHOSTADDR','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGTARGETSESSIONATTRS','AWFISHUB_TRAINER_PG_URL','AWFISHUB_TRAINER_RUNTIME_URL')
$savedEnvironment = @{}
foreach ($name in $savedNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
$ownerCredential = $null
$runtimeCredential = $null
$ownerPointer = [IntPtr]::Zero
$runtimePointer = [IntPtr]::Zero
$ownerPassword = $null
$runtimePassword = $null
$ownerSecret = $null
$runtimeSecret = $null

function Invoke-NativeCapture {
  param([Parameter(Mandatory=$true)][string]$FilePath,[Parameter(Mandatory=$true)][object[]]$ArgumentList)
  $previousPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $output = @(& $FilePath @ArgumentList 2>&1)
    $exitCode = $LASTEXITCODE
    return [pscustomobject]@{ Output = $output; ExitCode = $exitCode }
  } finally { $ErrorActionPreference = $previousPreference }
}

function Write-SafeDiagnostics {
  param([object[]]$Lines)
  foreach ($line in $Lines) {
    $safe = [string]$line
    foreach ($secret in @($ownerPassword,$runtimePassword,$ownerSecret,$runtimeSecret)) {
      if (-not [string]::IsNullOrEmpty($secret)) { $safe = $safe.Replace($secret,'<redacted>') }
    }
    $safe = [regex]::Replace($safe,'(?i)(postgres(?:ql)?://)[^\s/@]+:[^\s/@]+@','$1<credentials-redacted>@')
    if (-not [string]::IsNullOrWhiteSpace($safe)) { Write-Host $safe }
  }
}

function Invoke-PsqlJson {
  param([Parameter(Mandatory=$true)][string]$Database,[Parameter(Mandatory=$true)][string]$Query)
  $nativeArgs = @('-X','-w','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$env:PGUSER,'-d',$Database,'-c',$Query)
  $result = Invoke-NativeCapture -FilePath 'psql.exe' -ArgumentList $nativeArgs
  if ($result.ExitCode -ne 0) { Write-SafeDiagnostics $result.Output; throw "Read-only PostgreSQL verification failed for '$Database' (exit $($result.ExitCode))." }
  $raw = (($result.Output | ForEach-Object { [string]$_ }) -join "`n").Trim()
  try { return ($raw | ConvertFrom-Json -ErrorAction Stop) } catch { throw 'PostgreSQL returned invalid structured verification output.' }
}

try {
  $ownerCredential = Get-Credential -UserName $ownerName -Message 'Existing local database owner (127.0.0.1 only)'
  if ($null -eq $ownerCredential) { throw 'Owner credential prompt was cancelled.' }
  if ($ownerCredential.UserName -cne $ownerName) { throw 'Use the existing awfishub_dev migration-owner login.' }
  $runtimeCredential = Get-Credential -UserName $runtimeName -Message 'Existing restricted runtime (validation database only)'
  if ($null -eq $runtimeCredential) { throw 'Runtime credential prompt was cancelled.' }
  if ($runtimeCredential.UserName -cne $runtimeName) { throw 'Use the existing awfishub_t_app restricted-runtime login.' }

  $ownerPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  $runtimePointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password)
  $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPointer)
  $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($runtimePointer)
  $ownerSecret = [Uri]::EscapeDataString($ownerPassword)
  $runtimeSecret = [Uri]::EscapeDataString($runtimePassword)

  $env:PGHOST = '127.0.0.1'; $env:PGPORT = '5432'; $env:PGSSLMODE = 'disable'
  Remove-Item Env:PGHOSTADDR,Env:PGOPTIONS,Env:PGSERVICE,Env:PGSERVICEFILE,Env:PGTARGETSESSIONATTRS -ErrorAction SilentlyContinue
  $env:PGUSER = $ownerName; $env:PGPASSWORD = $ownerPassword; $env:PGDATABASE = $dbName

  $sources = @()
  foreach ($directory in $migrationDirs) {
    $migrationFile = Join-Path $directory.FullName 'migration.sql'
    $hash = (Get-FileHash -LiteralPath $migrationFile -Algorithm SHA256).Hash.ToLowerInvariant()
    $sources += [pscustomobject]@{ Name = $directory.Name; Checksum = $hash }
  }

  $ownerQuery = @"
SELECT json_build_object(
 'databaseName',current_database(),'currentUser',current_user,'sessionUser',session_user,
 'databaseOwner',pg_get_userbyid(d.datdba),'serverPort',inet_server_port(),
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false),
 'ownerLogin',r.rolcanlogin,'ownerSuperuser',r.rolsuper,'ownerCreateDb',r.rolcreatedb,
 'ownerCreateRole',r.rolcreaterole,'ownerReplication',r.rolreplication,'ownerBypassRls',r.rolbypassrls,
 'ownerMemberOfApp',pg_has_role(r.oid,to_regrole('awfishub_app'),'MEMBER'),
 'ownerMemberOfOperator',pg_has_role(r.oid,to_regrole('awfishub_operator'),'MEMBER'),
 'ownerSystemMembership',EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=to_regrole('awfishub_rbac_system') AND m.member=r.oid AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option),
 'publicConnect',EXISTS(SELECT 1 FROM aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE a.grantee=0 AND a.privilege_type='CONNECT'),
 'publicTemporary',EXISTS(SELECT 1 FROM aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE a.grantee=0 AND a.privilege_type='TEMPORARY'),
 'unresolved',(SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL),
 'rolledBack',(SELECT count(*) FROM public."_prisma_migrations" WHERE rolled_back_at IS NOT NULL),
 'history',(SELECT coalesce(json_agg(json_build_object('name',migration_name,'checksum',checksum,
   'finished',finished_at IS NOT NULL,'rolledBack',rolled_back_at IS NOT NULL) ORDER BY migration_name),'[]'::json)
   FROM public."_prisma_migrations"),
 'probeDatabaseExists',EXISTS(SELECT 1 FROM pg_database WHERE datname='$probeDbName'))::text
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()
"@
  $ownerState = Invoke-PsqlJson -Database $dbName -Query $ownerQuery
  if ($ownerState.databaseName -cne $dbName -or $ownerState.currentUser -cne $ownerName -or $ownerState.sessionUser -cne $ownerName) { throw 'Owner connection identity does not match the existing validation database contract.' }
  if ($ownerState.databaseOwner -cne $ownerName) { throw "Existing database is owned by '$($ownerState.databaseOwner)', not $ownerName." }
  if ([int]$ownerState.serverPort -ne 5432 -or -not $ownerState.serverLoopback -or -not $ownerState.clientLoopback -or $ownerState.ssl) { throw 'Owner connection did not resolve to local 127.0.0.1:5432 with SSL disabled.' }
  if (-not $ownerState.ownerLogin -or $ownerState.ownerSuperuser -or -not $ownerState.ownerCreateDb -or $ownerState.ownerCreateRole -or $ownerState.ownerReplication -or $ownerState.ownerBypassRls) { throw 'Migration-owner attributes differ from the approved local contract.' }
  if ($ownerState.ownerMemberOfApp -or $ownerState.ownerMemberOfOperator -or -not $ownerState.ownerSystemMembership) { throw 'Migration-owner role membership differs from the H1/H2 contract.' }
  if (-not $ownerState.publicConnect -or $ownerState.publicTemporary) { throw 'Existing database H1 ACL must retain PUBLIC CONNECT and deny PUBLIC TEMPORARY.' }
  if ($ownerState.probeDatabaseExists) { throw 'Generated HBA probe name already exists; refusing to test runtime against it.' }
  Write-Host "PASS: exact existing database identity and owner ($dbName / $ownerName / localhost:5432)."

  $actualHistory = @($ownerState.history)
  if ($actualHistory.Count -ne 41 -or [int]$ownerState.unresolved -ne 0 -or [int]$ownerState.rolledBack -ne 0) { throw "Expected 41 successful migrations, zero unresolved and zero rolled back; observed $($actualHistory.Count), $($ownerState.unresolved), $($ownerState.rolledBack)." }
  foreach ($source in $sources) {
    $row = @($actualHistory | Where-Object { $_.name -ceq $source.Name })
    if ($row.Count -ne 1 -or $row[0].checksum -cne $source.Checksum -or -not $row[0].finished -or $row[0].rolledBack) { throw "Migration verification failed for $($source.Name)." }
  }
  Write-Host 'PASS: all 41 migration names/checksums match; zero unresolved and zero rolled back.'

  $env:PGUSER = $runtimeName; $env:PGPASSWORD = $runtimePassword
  $runtimeQuery = @"
SELECT json_build_object(
 'databaseName',current_database(),'currentUser',current_user,'sessionUser',session_user,
 'databaseOwner',pg_get_userbyid(d.datdba),'serverPort',inet_server_port(),
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false),
 'login',r.rolcanlogin,'superuser',r.rolsuper,'createdb',r.rolcreatedb,'createrole',r.rolcreaterole,
 'replication',r.rolreplication,'bypassRls',r.rolbypassrls,
 'validUntilFuture',r.rolvaliduntil IS NOT NULL AND r.rolvaliduntil>clock_timestamp(),
 'appMembership',EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=to_regrole('awfishub_app') AND m.member=r.oid AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option),
 'membershipCount',(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid),
 'memberOfApp',pg_has_role(r.oid,to_regrole('awfishub_app'),'MEMBER'),
 'memberOfOperator',pg_has_role(r.oid,to_regrole('awfishub_operator'),'MEMBER'),
 'memberOfSystem',pg_has_role(r.oid,to_regrole('awfishub_rbac_system'),'MEMBER'),
 'schemaCreate',has_schema_privilege(current_user,'public','CREATE'),
 'connectPrivilege',has_database_privilege(current_user,current_database(),'CONNECT'))::text
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()
"@
  $runtimeState = Invoke-PsqlJson -Database $dbName -Query $runtimeQuery
  if ($runtimeState.databaseName -cne $dbName -or $runtimeState.currentUser -cne $runtimeName -or $runtimeState.sessionUser -cne $runtimeName -or $runtimeState.databaseOwner -cne $ownerName) { throw 'Restricted runtime connected with an unexpected database, login, session user, or owner.' }
  if ([int]$runtimeState.serverPort -ne 5432 -or -not $runtimeState.serverLoopback -or -not $runtimeState.clientLoopback -or $runtimeState.ssl) { throw 'Runtime connection did not resolve to localhost:5432 with SSL disabled.' }
  if (-not $runtimeState.login -or $runtimeState.superuser -or $runtimeState.createdb -or $runtimeState.createrole -or $runtimeState.replication -or $runtimeState.bypassRls -or -not $runtimeState.validUntilFuture) { throw 'Restricted-runtime role attributes or credential validity are unsafe.' }
  if (-not $runtimeState.appMembership -or [int]$runtimeState.membershipCount -ne 1 -or -not $runtimeState.memberOfApp -or $runtimeState.memberOfOperator -or $runtimeState.memberOfSystem -or $runtimeState.schemaCreate -or -not $runtimeState.connectPrivilege) { throw 'Restricted-runtime membership or database authorization does not match the approved contract.' }
  Write-Host 'PASS: restricted runtime credential, role attributes, membership and target-database authorization.'

  $probeArgs = @('-X','-w','-qAt','-h','127.0.0.1','-p','5432','-U',$runtimeName,'-d',$probeDbName,'-c','SELECT 1')
  $probeResult = Invoke-NativeCapture -FilePath 'psql.exe' -ArgumentList $probeArgs
  $probeText = (($probeResult.Output | ForEach-Object { [string]$_ }) -join "`n")
  if ($probeResult.ExitCode -eq 0 -or $probeText -notmatch '(?i)no pg_hba\.conf entry|pg_hba\.conf rejects connection') {
    Write-SafeDiagnostics @($probeText)
    throw 'Runtime HBA check did not deny an unrelated database name.'
  }
  Write-Host 'PASS: local pg_hba.conf rejects the restricted runtime for an unrelated database.'

  $env:PGUSER = $ownerName; $env:PGPASSWORD = $ownerPassword; $env:PGDATABASE = $dbName
  $ownerUser = [Uri]::EscapeDataString($ownerName)
  $runtimeUser = [Uri]::EscapeDataString($runtimeName)
  $ownerUrl = "postgresql://${ownerUser}:${ownerSecret}@127.0.0.1:5432/${dbName}?schema=public"
  $runtimeUrl = "postgresql://${runtimeUser}:${runtimeSecret}@127.0.0.1:5432/${dbName}?schema=public"
  $env:DATABASE_URL = $ownerUrl; $env:DIRECT_URL = $ownerUrl
  $env:AWFISHUB_TRAINER_PG_URL = $ownerUrl; $env:AWFISHUB_TRAINER_RUNTIME_URL = $runtimeUrl
  Write-Host "PASS: Prisma Client $prismaVersion generated query engine is present; running actual database-backed suite twice."

  for ($run = 1; $run -le 2; $run++) {
    Write-Host "START: academic PostgreSQL integration pass $run of 2."
    $testArgs = @('--import','tsx','--test','--test-concurrency=1','src/lib/academic-training.pg.test.ts')
    $testResult = Invoke-NativeCapture -FilePath 'node.exe' -ArgumentList $testArgs
    if ($testResult.ExitCode -ne 0) { Write-SafeDiagnostics $testResult.Output; throw "Academic PostgreSQL integration pass $run failed (exit $($testResult.ExitCode))." }
    Write-SafeDiagnostics $testResult.Output
    Write-Host "PASS: actual academic PostgreSQL integration pass $run of 2."
  }
  Write-Host 'PASS: both complete database-backed integration passes succeeded.'
} finally {
  foreach ($name in $savedNames) { try { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],'Process') } catch { } }
  if ($ownerPointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPointer) } catch { } }
  if ($runtimePointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($runtimePointer) } catch { } }
  if ($ownerCredential -and $ownerCredential.Password) { try { $ownerCredential.Password.Dispose() } catch { } }
  if ($runtimeCredential -and $runtimeCredential.Password) { try { $runtimeCredential.Password.Dispose() } catch { } }
  $ownerPassword = $null; $runtimePassword = $null; $ownerSecret = $null; $runtimeSecret = $null
  $ownerUrl = $null; $runtimeUrl = $null
}
