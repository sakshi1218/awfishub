[CmdletBinding()]
param(
  [switch]$PreflightOnly
)

$ErrorActionPreference = 'Stop'
$dbName = 'awfishub_trainer_batch3_validation_v2'
$probeDbName = 'awf_hba_probe_' + [guid]::NewGuid().ToString('N')
$ownerName = 'awfishub_dev'
$runtimeName = 'awfishub_t_app'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -cne $root) { throw 'Run this script from the AWfisHub repository root.' }
if (-not (Test-Path 'prisma/schema.prisma') -or -not (Test-Path 'prisma/migrations/20261222100000_trainer_batch3_academic_outcomes/migration.sql')) { throw 'Trainer migration sources are unavailable.' }
if (-not (Test-Path 'scripts/db/h1-revoke-public-temp.sql')) { throw 'The reviewed database-specific H1 prerequisite script is unavailable.' }
$migrationDirectories = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | Where-Object { $_.Name -match '^\d{14}_.+' })
if ($migrationDirectories.Count -ne 41) { throw "Expected 41 timestamped Prisma migrations; found $($migrationDirectories.Count)." }
if (-not (Test-Path -LiteralPath 'node_modules/tsx')) { throw 'The local tsx test runner is unavailable.' }

$requiredCommands = @('psql.exe', 'createdb.exe', 'node.exe')
foreach ($commandName in $requiredCommands) {
  if (-not (Get-Command $commandName -ErrorAction SilentlyContinue)) { throw "Required local command is unavailable: $commandName" }
}
$prismaCommand = Join-Path $root 'node_modules/.bin/prisma.cmd'
$schemaEngine = Join-Path $root 'node_modules/@prisma/engines/schema-engine-windows.exe'
if (-not (Test-Path -LiteralPath $prismaCommand) -or -not (Test-Path -LiteralPath $schemaEngine)) { throw 'The installed Prisma CLI or Windows schema engine is unavailable.' }

$savedNames = @('DATABASE_URL','DIRECT_URL','PGHOST','PGHOSTADDR','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGTARGETSESSIONATTRS','AWFISHUB_TRAINER_PG_URL','AWFISHUB_TRAINER_RUNTIME_URL','PRISMA_SCHEMA_ENGINE_BINARY','PRISMA_ENGINES_CHECKSUM_IGNORED')
$saved = @{}
foreach ($name in $savedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerCredential = $null
$runtimeCredential = $null
$ownerPointer = [IntPtr]::Zero
$runtimePointer = [IntPtr]::Zero
$ownerPassword = $null
$runtimePassword = $null
$ownerSecret = $null
$runtimeSecret = $null
$ownerUrl = $null
$runtimeUrl = $null
$createdbArgs = $null

function Invoke-PsqlJson {
  param([Parameter(Mandatory=$true)][string]$Query, [Parameter(Mandatory=$true)][string]$Database)
  $nativeArgs = @('-X','-w','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U',$env:PGUSER,'-d',$Database,'-c',$Query)
  $nativeResult = Invoke-NativeCapture -FilePath 'psql.exe' -ArgumentList $nativeArgs
  if ($nativeResult.ExitCode -ne 0) { Write-SafeDiagnostics $nativeResult.Output; throw "Read-only PostgreSQL query failed for database '$Database' (exit $($nativeResult.ExitCode))." }
  $json = (($nativeResult.Output | ForEach-Object { [string]$_ }) -join "`n").Trim()
  if (-not $json) { throw "PostgreSQL returned no structured result for database '$Database'." }
  try { return ($json | ConvertFrom-Json -ErrorAction Stop) } catch { throw "PostgreSQL returned invalid structured output for database '$Database'." }
}

function Invoke-ExpectedPsqlFailure {
  param([Parameter(Mandatory=$true)][string]$Database)
  $nativeArgs = @('-X','-w','-qAt','-h','127.0.0.1','-p','5432','-U',$env:PGUSER,'-d',$Database,'-c','SELECT 1')
  $nativeResult = Invoke-NativeCapture -FilePath 'psql.exe' -ArgumentList $nativeArgs
  return [pscustomobject]@{ ExitCode = $nativeResult.ExitCode; Text = (($nativeResult.Output | ForEach-Object { [string]$_ }) -join "`n") }
}

function Invoke-NativeCapture {
  param([Parameter(Mandatory=$true)][string]$FilePath, [Parameter(Mandatory=$true)][object[]]$ArgumentList)
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    # Windows PowerShell 5.1 wraps native stderr as NativeCommandError records. Continue locally
    # so redirection captures those records; the caller still fails closed on the native exit code.
    $ErrorActionPreference = 'Continue'
    $output = @(& $FilePath @ArgumentList 2>&1)
    $exitCode = $LASTEXITCODE
    return [pscustomobject]@{ Output = $output; ExitCode = $exitCode }
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
}

function Invoke-CheckedNativeCommand {
  param(
    [Parameter(Mandatory=$true)][string]$FilePath,
    [Parameter(Mandatory=$true)][object[]]$ArgumentList,
    [Parameter(Mandatory=$true)][string]$FailureMessage
  )
  $nativeResult = Invoke-NativeCapture -FilePath $FilePath -ArgumentList $ArgumentList
  if ($nativeResult.ExitCode -ne 0) {
    Write-SafeDiagnostics $nativeResult.Output
    throw "$FailureMessage (exit $($nativeResult.ExitCode))."
  }
  return $nativeResult
}

function Restore-ProcessEnvironment {
  param([Parameter(Mandatory=$true)][string[]]$Names, [Parameter(Mandatory=$true)][hashtable]$Snapshot)
  foreach ($name in $Names) {
    try { [Environment]::SetEnvironmentVariable($name, $Snapshot[$name], 'Process') } catch { }
  }
}

function Invoke-ValidationExecutionSequence {
  param(
    [Parameter(Mandatory=$true)][scriptblock]$CheckDatabaseAbsent,
    [Parameter(Mandatory=$true)][scriptblock]$InspectExistingDatabase,
    [Parameter(Mandatory=$true)][scriptblock]$CreateDatabase,
    [Parameter(Mandatory=$true)][scriptblock]$VerifyDatabaseOwnership,
    [Parameter(Mandatory=$true)][scriptblock]$ApplyDatabasePrerequisites,
    [Parameter(Mandatory=$true)][scriptblock]$VerifyDatabasePrerequisites,
    [Parameter(Mandatory=$true)][scriptblock]$VerifyRuntime,
    [Parameter(Mandatory=$true)][scriptblock]$ApplyMigrations,
    [Parameter(Mandatory=$true)][scriptblock]$VerifyMigrationHistory,
    [Parameter(Mandatory=$true)][scriptblock]$RunIntegration,
    [switch]$PreflightOnly
  )
  if (& $CheckDatabaseAbsent) {
    & $InspectExistingDatabase
    throw "The dedicated database $dbName already exists. It was inspected read-only and preserved; this runner will not reuse, reset, or delete it."
  }
  if ($PreflightOnly) { Write-Host 'PASS: read-only preflight complete; database creation and runtime connectivity are deferred.'; return }
  & $CreateDatabase
  & $VerifyDatabaseOwnership
  & $ApplyDatabasePrerequisites
  & $VerifyDatabasePrerequisites
  & $VerifyRuntime
  & $ApplyMigrations
  & $VerifyMigrationHistory
  & $RunIntegration
}

function Assert-Check {
  param([Parameter(Mandatory=$true)][string]$Name, [Parameter(Mandatory=$true)]$Value)
  $passed = [bool]$Value
  if ($passed) { Write-Host "PASS: $Name" } else { Write-Host "FAIL: $Name" }
  if (-not $passed) { $script:failedChecks.Add($Name) }
}

function Write-SafeDiagnostics {
  param([object[]]$Lines)
  foreach ($line in $Lines) {
    $safeLine = [string]$line
    foreach ($secret in @($ownerPassword,$runtimePassword,$ownerSecret,$runtimeSecret)) {
      if (-not [string]::IsNullOrEmpty($secret)) { $safeLine = $safeLine.Replace($secret, '<redacted>') }
    }
    $safeLine = [regex]::Replace($safeLine, '(?i)(postgres(?:ql)?://)[^\s/@]+:[^\s/@]+@', '$1<credentials-redacted>@')
    if (-not [string]::IsNullOrWhiteSpace($safeLine)) { Write-Host $safeLine }
  }
}

$failedChecks = New-Object 'System.Collections.Generic.List[string]'
try {
  $ownerCredential = Get-Credential -UserName $ownerName -Message 'Local PostgreSQL migration owner (127.0.0.1 only)'
  if ($null -eq $ownerCredential) { throw 'Migration-owner credential prompt was cancelled.' }
  if ($ownerCredential.UserName -cne $ownerName) { throw 'Migration login must be the verified local awfishub_dev owner.' }
  $runtimeCredential = Get-Credential -UserName $runtimeName -Message 'Restricted local runtime (dedicated validation database only)'
  if ($null -eq $runtimeCredential) { throw 'Restricted-runtime credential prompt was cancelled.' }
  if ($runtimeCredential.UserName -cne $runtimeName) { throw 'Runtime login must be the restricted local awfishub_t_app account.' }

  $ownerPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  $runtimePointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password)
  $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPointer)
  $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($runtimePointer)
  $ownerSecret = [Uri]::EscapeDataString($ownerPassword)
  $runtimeSecret = [Uri]::EscapeDataString($runtimePassword)

  $env:PGHOST = '127.0.0.1'; $env:PGPORT = '5432'; $env:PGDATABASE = 'postgres'; $env:PGSSLMODE = 'disable'
  Remove-Item Env:PGHOSTADDR,Env:PGOPTIONS,Env:PGSERVICE,Env:PGSERVICEFILE,Env:PGTARGETSESSIONATTRS -ErrorAction SilentlyContinue
  $env:PGUSER = $ownerName; $env:PGPASSWORD = $ownerPassword

  $identityQuery = @"
SELECT json_build_object(
  'databaseName', current_database(), 'currentUser', current_user, 'sessionUser', session_user,
  'serverPort', inet_server_port(), 'serverAddress', inet_server_addr()::text, 'clientAddress', inet_client_addr()::text,
  'serverLoopback', (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1'),
  'clientLoopback', (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1'),
  'ssl', coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false),
  'ownerCanLogin', r.rolcanlogin, 'ownerIsSuperuser', r.rolsuper, 'ownerCanCreateDb', r.rolcreatedb,
  'ownerCanCreateRole', r.rolcreaterole, 'ownerCanReplicate', r.rolreplication, 'ownerBypassesRls', r.rolbypassrls,
  'ownerIsMemberOfApp', pg_has_role(r.oid, to_regrole('awfishub_app'), 'MEMBER'),
  'ownerIsMemberOfOperator', pg_has_role(r.oid, to_regrole('awfishub_operator'), 'MEMBER'),
  'appIsMemberOfOwner', pg_has_role(to_regrole('awfishub_app'), r.oid, 'MEMBER'),
  'operatorIsMemberOfOwner', pg_has_role(to_regrole('awfishub_operator'), r.oid, 'MEMBER'),
  'systemIsMemberOfOwner', pg_has_role(to_regrole('awfishub_rbac_system'), r.oid, 'MEMBER'),
  'appIsMemberOfSystem', pg_has_role(to_regrole('awfishub_app'), to_regrole('awfishub_rbac_system'), 'MEMBER'),
  'appIsMemberOfOperator', pg_has_role(to_regrole('awfishub_app'), to_regrole('awfishub_operator'), 'MEMBER'),
  'ownerHasRequiredSystemMembership', EXISTS (
    SELECT 1 FROM pg_auth_members m WHERE m.roleid = to_regrole('awfishub_rbac_system') AND m.member = r.oid
      AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option),
  'groupRoles', (SELECT json_agg(json_build_object('name', rolname, 'login', rolcanlogin, 'superuser', rolsuper,
      'createdb', rolcreatedb, 'createrole', rolcreaterole, 'replication', rolreplication, 'bypassRls', rolbypassrls)
    ORDER BY rolname) FROM pg_roles WHERE rolname IN ('awfishub_app','awfishub_operator','awfishub_rbac_system')),
  'groupMemberships', (SELECT json_agg(json_build_object('group',g.rolname,'member',m.member::regrole::text,
      'inherit',m.inherit_option,'set',m.set_option,'admin',m.admin_option) ORDER BY g.rolname,m.member::regrole::text)
    FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid
    WHERE g.rolname IN ('awfishub_app','awfishub_operator','awfishub_rbac_system')),
  'runtimeRole', (SELECT json_build_object('exists', true, 'login', rolcanlogin, 'superuser', rolsuper,
      'createdb', rolcreatedb, 'createrole', rolcreaterole, 'replication', rolreplication, 'bypassRls', rolbypassrls,
      'credentialUnexpired', rolvaliduntil IS NULL OR rolvaliduntil > clock_timestamp(),
      'validUntilDate', rolvaliduntil::date::text, 'membershipCount', (SELECT count(*) FROM pg_auth_members m WHERE m.member=pg_roles.oid),
      'membershipOptions', EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = to_regrole('awfishub_app')
        AND m.member = pg_roles.oid AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option),
      'memberOfApp', pg_has_role(pg_roles.oid, to_regrole('awfishub_app'), 'MEMBER'),
      'memberOfOperator', pg_has_role(pg_roles.oid, to_regrole('awfishub_operator'), 'MEMBER'),
      'memberOfSystem', pg_has_role(pg_roles.oid, to_regrole('awfishub_rbac_system'), 'MEMBER'))
    FROM pg_roles WHERE rolname = 'awfishub_t_app'),
  'operatorLogin', (SELECT json_build_object('exists', true, 'login', rolcanlogin, 'superuser', rolsuper,
      'createdb', rolcreatedb, 'createrole', rolcreaterole, 'replication', rolreplication, 'bypassRls', rolbypassrls,
      'credentialUnexpired', rolvaliduntil IS NULL OR rolvaliduntil > clock_timestamp(),
      'validUntilDate', rolvaliduntil::date::text, 'membershipCount', (SELECT count(*) FROM pg_auth_members m WHERE m.member=pg_roles.oid),
      'membershipOptions', EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = to_regrole('awfishub_operator')
        AND m.member = pg_roles.oid AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option),
      'memberOfOperator', pg_has_role(pg_roles.oid, 'awfishub_operator', 'MEMBER'))
    FROM pg_roles WHERE rolname = 'awfishub_t_operator')
)::text
FROM pg_roles r WHERE r.rolname = current_user
"@
  $identity = Invoke-PsqlJson -Query $identityQuery -Database 'postgres'
  Assert-Check 'maintenance database identity is postgres' ($identity.databaseName -ceq 'postgres')
  Assert-Check 'connected role and session_user are awfishub_dev' ($identity.currentUser -ceq $ownerName -and $identity.sessionUser -ceq $ownerName)
  Assert-Check 'PostgreSQL endpoint is localhost:5432 without SSL' ([int]$identity.serverPort -eq 5432 -and $identity.serverLoopback -and $identity.clientLoopback -and -not $identity.ssl)
  Assert-Check 'migration owner is LOGIN' $identity.ownerCanLogin
  Assert-Check 'migration owner is NOSUPERUSER' (-not $identity.ownerIsSuperuser)
  Assert-Check 'migration owner is CREATEDB' $identity.ownerCanCreateDb
  Assert-Check 'migration owner is NOCREATEROLE' (-not $identity.ownerCanCreateRole)
  Assert-Check 'migration owner is NOREPLICATION' (-not $identity.ownerCanReplicate)
  Assert-Check 'migration owner is NOBYPASSRLS' (-not $identity.ownerBypassesRls)
  Assert-Check 'owner has no app membership (pg_has_role MEMBER)' (-not $identity.ownerIsMemberOfApp)
  Assert-Check 'owner has no operator membership (pg_has_role MEMBER)' (-not $identity.ownerIsMemberOfOperator)
  Assert-Check 'app is not a member of the owner' (-not $identity.appIsMemberOfOwner)
  Assert-Check 'operator is not a member of the owner' (-not $identity.operatorIsMemberOfOwner)
  Assert-Check 'system role is not a member of the owner' (-not $identity.systemIsMemberOfOwner)
  Assert-Check 'app is not a member of the system role' (-not $identity.appIsMemberOfSystem)
  Assert-Check 'app is not a member of the operator role' (-not $identity.appIsMemberOfOperator)
  Assert-Check 'owner has required awfishub_rbac_system membership with INHERIT FALSE, SET TRUE, ADMIN FALSE' $identity.ownerHasRequiredSystemMembership

  $groupRoles = @($identity.groupRoles)
  Assert-Check 'all three required NOLOGIN group roles exist' ($groupRoles.Count -eq 3)
  foreach ($role in $groupRoles) {
    Assert-Check "$($role.name) is NOLOGIN" (-not $role.login)
    Assert-Check "$($role.name) is NOSUPERUSER" (-not $role.superuser)
    Assert-Check "$($role.name) is NOCREATEDB" (-not $role.createdb)
    Assert-Check "$($role.name) is NOCREATEROLE" (-not $role.createrole)
    Assert-Check "$($role.name) is NOREPLICATION" (-not $role.replication)
    Assert-Check "$($role.name) is NOBYPASSRLS" (-not $role.bypassRls)
  }
  $groupMemberships = @($identity.groupMemberships)
  $expectedMemberships = @(
    @{ group = 'awfishub_app'; member = 'awfishub_t_app'; inherit = $true; set = $false; admin = $false },
    @{ group = 'awfishub_operator'; member = 'awfishub_t_operator'; inherit = $true; set = $false; admin = $false },
    @{ group = 'awfishub_rbac_system'; member = 'awfishub_dev'; inherit = $false; set = $true; admin = $false }
  )
  Assert-Check 'all required and prohibited group memberships match the complete H1/H2 topology' ($groupMemberships.Count -eq $expectedMemberships.Count -and @($expectedMemberships | Where-Object {
    $expected = $_
    -not (@($groupMemberships | Where-Object { $_.group -ceq $expected.group -and $_.member -ceq $expected.member -and $_.inherit -eq $expected.inherit -and $_.set -eq $expected.set -and $_.admin -eq $expected.admin }).Count -eq 1)
  }).Count -eq 0)

  $runtimeRole = $identity.runtimeRole
  Assert-Check 'restricted runtime role exists' ($null -ne $runtimeRole)
  if ($null -ne $runtimeRole) {
    Assert-Check 'runtime is LOGIN' $runtimeRole.login
    Assert-Check 'runtime is NOSUPERUSER' (-not $runtimeRole.superuser)
    Assert-Check 'runtime is NOCREATEDB' (-not $runtimeRole.createdb)
    Assert-Check 'runtime is NOCREATEROLE' (-not $runtimeRole.createrole)
    Assert-Check 'runtime is NOREPLICATION' (-not $runtimeRole.replication)
    Assert-Check 'runtime is NOBYPASSRLS' (-not $runtimeRole.bypassRls)
    Assert-Check 'runtime credential expiry is in the future' $runtimeRole.credentialUnexpired
    Assert-Check 'runtime account expiry date is 2027-01-05' ($runtimeRole.validUntilDate -ceq '2027-01-05')
    Assert-Check 'runtime has no membership beyond awfishub_app' ([int]$runtimeRole.membershipCount -eq 1)
    Assert-Check 'runtime has required awfishub_app membership options' $runtimeRole.membershipOptions
    Assert-Check 'runtime is a member of awfishub_app (pg_has_role MEMBER)' $runtimeRole.memberOfApp
    Assert-Check 'runtime is not a member of awfishub_operator' (-not $runtimeRole.memberOfOperator)
    Assert-Check 'runtime is not a member of awfishub_rbac_system' (-not $runtimeRole.memberOfSystem)
  }
  $operatorLogin = $identity.operatorLogin
  Assert-Check 'restricted operator login exists' ($null -ne $operatorLogin)
  if ($null -ne $operatorLogin) {
    Assert-Check 'operator test login is LOGIN' $operatorLogin.login
    Assert-Check 'operator test login is NOSUPERUSER' (-not $operatorLogin.superuser)
    Assert-Check 'operator test login is NOCREATEDB' (-not $operatorLogin.createdb)
    Assert-Check 'operator test login is NOCREATEROLE' (-not $operatorLogin.createrole)
    Assert-Check 'operator test login is NOREPLICATION' (-not $operatorLogin.replication)
    Assert-Check 'operator test login is NOBYPASSRLS' (-not $operatorLogin.bypassRls)
    Assert-Check 'operator test login credential expiry is in the future' $operatorLogin.credentialUnexpired
    Assert-Check 'operator test login expiry date is 2027-01-05' ($operatorLogin.validUntilDate -ceq '2027-01-05')
    Assert-Check 'operator test login has no other membership' ([int]$operatorLogin.membershipCount -eq 1)
    Assert-Check 'operator test login has required membership options' $operatorLogin.membershipOptions
    Assert-Check 'operator test login is not a member of any other group' $operatorLogin.memberOfOperator
  }

  if ($failedChecks.Count -gt 0) { throw "Read-only preflight found $($failedChecks.Count) failed prerequisites; no memberships or databases were changed." }

  Invoke-ValidationExecutionSequence `
    -CheckDatabaseAbsent {
      $databaseQuery = "SELECT json_build_object('exists', EXISTS (SELECT 1 FROM pg_database WHERE datname = '$dbName'), 'probeExists', EXISTS (SELECT 1 FROM pg_database WHERE datname = '$probeDbName'))::text"
      $databaseState = Invoke-PsqlJson -Query $databaseQuery -Database 'postgres'
      if (-not $databaseState.exists) { Write-Host "PASS: dedicated database '$dbName' does not exist." }
      if ($databaseState.probeExists) { throw 'The generated pg_hba probe database name already exists; no runtime connection was attempted.' }
      return [bool]$databaseState.exists
    } `
    -InspectExistingDatabase {
      $existingQuery = @"
SELECT json_build_object(
  'databaseName', current_database(), 'owner', pg_get_userbyid(d.datdba),
  'isOwner', d.datdba = (SELECT oid FROM pg_roles WHERE rolname = current_user),
  'migrationTableExists', to_regclass('public."_prisma_migrations"') IS NOT NULL
)::text FROM pg_database d WHERE d.datname = current_database()
"@
      try {
        $existing = Invoke-PsqlJson -Query $existingQuery -Database $dbName
        Write-Host ("Existing database preserved: name={0}; owner={1}; ownerMatchesMigrationRole={2}; migrationHistoryTable={3}" -f $existing.databaseName,$existing.owner,$existing.isOwner,$existing.migrationTableExists)
        if ($existing.migrationTableExists) {
          $historyQuery = @"
SELECT coalesce(json_agg(json_build_object('name',migration_name,'checksum',checksum,'finished',finished_at IS NOT NULL,
  'rolledBack',rolled_back_at IS NOT NULL,'startedAt',started_at,'finishedAt',finished_at,'rolledBackAt',rolled_back_at)
  ORDER BY migration_name),'[]'::json)::text FROM public."_prisma_migrations"
"@
          $history = @(Invoke-PsqlJson -Query $historyQuery -Database $dbName)
          $successful = @($history | Where-Object { $_.finished -and -not $_.rolledBack }).Count
          $unresolved = @($history | Where-Object { -not $_.finished -and -not $_.rolledBack }).Count
          $rolledBack = @($history | Where-Object { $_.rolledBack }).Count
          Write-Host ("Read-only migration history: records={0}; successful={1}; unresolved={2}; rolledBack={3}" -f $history.Count,$successful,$unresolved,$rolledBack)
          foreach ($migration in $history) { Write-Host ("  {0} checksum={1} finished={2} rolledBack={3}" -f $migration.name,$migration.checksum,$migration.finished,$migration.rolledBack) }
        } else { Write-Host 'Read-only migration history: _prisma_migrations table is absent.' }
      } catch { Write-Host "Existing database '$dbName' found; read-only ownership/history inspection could not complete with the supplied migration owner." }
    } `
    -CreateDatabase {
      $createdbArgs = @('--host=127.0.0.1','--port=5432',"--username=$ownerName", "--owner=$ownerName", $dbName)
      $createdbResult = Invoke-CheckedNativeCommand -FilePath 'createdb.exe' -ArgumentList $createdbArgs -FailureMessage 'Could not create the fresh local validation database; no existing database was changed'
      Write-Host "PASS: created fresh database '$dbName' using $ownerName."
    } `
    -VerifyDatabaseOwnership {
      $ownerDatabaseQuery = @"
SELECT json_build_object('databaseName',current_database(),'currentUser',current_user,
 'databaseOwner',pg_get_userbyid(d.datdba),'schemaOwner',pg_get_userbyid(n.nspowner),
 'canCreatePublicSchema',has_schema_privilege(current_user,'public','CREATE'),
 'serverPort',inet_server_port(),'serverAddress',inet_server_addr()::text,'clientAddress',inet_client_addr()::text,
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false))::text
FROM pg_database d CROSS JOIN pg_namespace n WHERE d.datname=current_database() AND n.nspname='public'
"@
      $ownerDatabase = Invoke-PsqlJson -Query $ownerDatabaseQuery -Database $dbName
      Assert-Check 'new database and connected owner identity are correct' ($ownerDatabase.databaseName -ceq $dbName -and $ownerDatabase.currentUser -ceq $ownerName)
      Assert-Check 'new database is owned by awfishub_dev' ($ownerDatabase.databaseOwner -ceq $ownerName)
      Assert-Check 'public schema ownership permits migration CREATE' ($ownerDatabase.schemaOwner -ceq 'pg_database_owner' -and $ownerDatabase.canCreatePublicSchema)
      Assert-Check 'owner connection is localhost:5432 without SSL' ([int]$ownerDatabase.serverPort -eq 5432 -and $ownerDatabase.serverLoopback -and $ownerDatabase.clientLoopback -and -not $ownerDatabase.ssl)
      if ($failedChecks.Count -gt 0) { throw 'New database ownership prerequisites failed; migrations were not applied.' }
    } `
    -ApplyDatabasePrerequisites {
      $h1Args = @('-X','-w','-v','ON_ERROR_STOP=1','-v',"target_db=$dbName",'-h','127.0.0.1','-p','5432','-U',$ownerName,'-d',$dbName,'-f',(Join-Path $root 'scripts/db/h1-revoke-public-temp.sql'))
      $h1Result = Invoke-CheckedNativeCommand -FilePath 'psql.exe' -ArgumentList $h1Args -FailureMessage 'Database-specific H1 TEMPORARY prerequisite failed. The new disposable database was preserved'
      Write-Host 'PASS: database-specific H1 prerequisite revoked PUBLIC TEMPORARY and preserved PUBLIC CONNECT.'
    } `
    -VerifyDatabasePrerequisites {
      $databaseAclQuery = @"
SELECT json_build_object(
 'databaseOwner',pg_get_userbyid(d.datdba),
 'publicConnect',EXISTS (SELECT 1 FROM aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE a.grantee=0 AND a.privilege_type='CONNECT'),
 'publicTemporary',EXISTS (SELECT 1 FROM aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE a.grantee=0 AND a.privilege_type='TEMPORARY'),
 'awfishubDatabaseGrants',EXISTS (SELECT 1 FROM aclexplode(d.datacl) a JOIN pg_roles r ON r.oid=a.grantee WHERE r.rolname LIKE 'awfishub\_%' AND a.grantee<>d.datdba))::text
FROM pg_database d WHERE d.datname=current_database()
"@
      $databaseAcl = Invoke-PsqlJson -Query $databaseAclQuery -Database $dbName
      Assert-Check 'database remains owned by migration owner' ($databaseAcl.databaseOwner -ceq $ownerName)
      Assert-Check 'database retains PUBLIC CONNECT and revokes PUBLIC TEMPORARY' ($databaseAcl.publicConnect -and -not $databaseAcl.publicTemporary)
      Assert-Check 'no awfishub role has a database-level grant' (-not $databaseAcl.awfishubDatabaseGrants)
      if ($failedChecks.Count -gt 0) { throw 'Fresh database security prerequisites differ from H1; migrations were not applied.' }
    } `
    -VerifyRuntime {
      $env:PGUSER = $runtimeName; $env:PGPASSWORD = $runtimePassword; $env:PGDATABASE = $dbName
      $runtimeDatabaseQuery = @"
SELECT json_build_object('databaseName',current_database(),'currentUser',current_user,'sessionUser',session_user,
 'databaseOwner',pg_get_userbyid(d.datdba),'serverPort',inet_server_port(),'serverAddress',inet_server_addr()::text,
 'clientAddress',inet_client_addr()::text,
 'serverLoopback',(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1'),
 'clientLoopback',(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1'),
 'ssl',coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false),
 'canCreateDb',r.rolcreatedb,'canCreateRole',r.rolcreaterole,'isSuperuser',r.rolsuper,
 'canReplicate',r.rolreplication,'bypassRls',r.rolbypassrls,
 'schemaCreate',has_schema_privilege(current_user,'public','CREATE'),
 'appMembership',EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=to_regrole('awfishub_app') AND m.member=r.oid AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option),
 'operatorMembership',pg_has_role(r.oid,to_regrole('awfishub_operator'),'MEMBER'),
 'systemMembership',pg_has_role(r.oid,to_regrole('awfishub_rbac_system'),'MEMBER'),
 'connectPrivilege',has_database_privilege(current_user,current_database(),'CONNECT'))::text
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()
"@
      $runtimeDatabase = Invoke-PsqlJson -Query $runtimeDatabaseQuery -Database $dbName
      Assert-Check 'restricted runtime connected only to the created validation database' ($runtimeDatabase.databaseName -ceq $dbName -and $runtimeDatabase.currentUser -ceq $runtimeName -and $runtimeDatabase.sessionUser -ceq $runtimeName)
      Assert-Check 'runtime sees awfishub_dev as database owner' ($runtimeDatabase.databaseOwner -ceq $ownerName)
      Assert-Check 'runtime connection is localhost:5432 without SSL' ([int]$runtimeDatabase.serverPort -eq 5432 -and $runtimeDatabase.serverLoopback -and $runtimeDatabase.clientLoopback -and -not $runtimeDatabase.ssl)
      Assert-Check 'runtime role remains restricted and cannot create schema, databases, or roles' (-not $runtimeDatabase.isSuperuser -and -not $runtimeDatabase.canCreateDb -and -not $runtimeDatabase.canCreateRole -and -not $runtimeDatabase.canReplicate -and -not $runtimeDatabase.bypassRls -and -not $runtimeDatabase.schemaCreate)
      Assert-Check 'runtime holds only its required awfishub_app membership' ($runtimeDatabase.appMembership -and -not $runtimeDatabase.operatorMembership -and -not $runtimeDatabase.systemMembership)
      Assert-Check 'runtime has database CONNECT' $runtimeDatabase.connectPrivilege
      if ($failedChecks.Count -gt 0) { throw 'Restricted-runtime database connection or privilege checks failed; migrations were not applied.' }
      $hbaProbe = Invoke-ExpectedPsqlFailure -Database $probeDbName
      $hbaRuleDenied = $hbaProbe.ExitCode -ne 0 -and $hbaProbe.Text -match '(?i)no pg_hba\.conf entry|pg_hba\.conf rejects connection'
      Assert-Check 'pg_hba.conf denies the restricted runtime an unrelated database' $hbaRuleDenied
      if (-not $hbaRuleDenied) {
        Write-SafeDiagnostics @($hbaProbe.Text)
        throw "The runtime pg_hba rule is broader than the dedicated database. Constrain it to host $dbName $runtimeName 127.0.0.1/32 scram-sha-256 and remove or narrow matching broader allow rules."
      }
      $env:PGUSER = $ownerName; $env:PGPASSWORD = $ownerPassword
    } `
    -ApplyMigrations {
      $ownerUser = [Uri]::EscapeDataString($ownerName)
      $ownerUrl = "postgresql://${ownerUser}:${ownerSecret}@127.0.0.1:5432/${dbName}?schema=public"
      $env:DATABASE_URL = $ownerUrl; $env:DIRECT_URL = $ownerUrl; $env:AWFISHUB_TRAINER_PG_URL = $ownerUrl
      $env:PRISMA_SCHEMA_ENGINE_BINARY = $schemaEngine
      Remove-Item Env:PRISMA_ENGINES_CHECKSUM_IGNORED -ErrorAction SilentlyContinue
      $migrationResult = Invoke-CheckedNativeCommand -FilePath $prismaCommand -ArgumentList @('migrate','deploy') -FailureMessage 'Prisma migration deployment failed'
      Write-Host 'PASS: Prisma applied the complete migration source history.'
    } `
    -VerifyMigrationHistory {
      $statusResult = Invoke-CheckedNativeCommand -FilePath $prismaCommand -ArgumentList @('migrate','status') -FailureMessage 'Prisma migration status failed; the history is not accepted'
      Write-Host 'PASS: Prisma migration status reports no unresolved migrations.'
    } `
    -RunIntegration {
      $runtimeUser = [Uri]::EscapeDataString($runtimeName)
      $runtimeUrl = "postgresql://${runtimeUser}:${runtimeSecret}@127.0.0.1:5432/${dbName}?schema=public"
      $env:AWFISHUB_TRAINER_RUNTIME_URL = $runtimeUrl
      $testArgs = @('--import','tsx','--test','--test-concurrency=1','src/lib/academic-training.pg.test.ts')
      $testResult = Invoke-CheckedNativeCommand -FilePath 'node.exe' -ArgumentList $testArgs -FailureMessage 'Academic PostgreSQL integration suite failed. Restricted-runtime validation is not accepted'
      Write-Host 'PASS: integration suite verified source checksums, 12 academic tables, 14 Trainer permissions, 20 Founder permissions, unchanged Admin/Employee fingerprints, and restricted-runtime writes, scope, release, correction, revocation, and transactional auditing.'
      Write-Host 'PASS: complete local PostgreSQL validation finished.'
    } `
    -PreflightOnly:$PreflightOnly
} finally {
  Restore-ProcessEnvironment -Names $savedNames -Snapshot $saved
  if ($ownerPointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPointer) } catch { } }
  if ($runtimePointer -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($runtimePointer) } catch { } }
  if ($ownerCredential -and $ownerCredential.Password) { try { $ownerCredential.Password.Dispose() } catch { } }
  if ($runtimeCredential -and $runtimeCredential.Password) { try { $runtimeCredential.Password.Dispose() } catch { } }
  $ownerPassword = $null; $runtimePassword = $null; $ownerSecret = $null; $runtimeSecret = $null
  $ownerUrl = $null; $runtimeUrl = $null; $createdbArgs = $null
  $ownerCredential = $null; $runtimeCredential = $null
}
