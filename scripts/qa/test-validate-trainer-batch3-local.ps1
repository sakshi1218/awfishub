$ErrorActionPreference = 'Stop'
$runnerPath = Join-Path $PSScriptRoot 'validate-trainer-batch3-local.ps1'
$runnerText = Get-Content -Raw -LiteralPath $runnerPath
$tokens = $null
$parseErrors = $null
$runnerAst = [System.Management.Automation.Language.Parser]::ParseInput($runnerText, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) { throw 'The local validation runner does not parse in Windows PowerShell.' }

$functionNames = @('Write-SafeDiagnostics','Invoke-NativeCapture','Invoke-CheckedNativeCommand','Invoke-PsqlJson','Invoke-ExpectedPsqlFailure','Restore-ProcessEnvironment','Invoke-ValidationExecutionSequence')
foreach ($functionName in $functionNames) {
  $functionAst = $runnerAst.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true)
  if ($null -eq $functionAst) { throw "Production function '$functionName' was not found in the runner." }
  Invoke-Expression $functionAst.Extent.Text
}
$script:dbName = 'awfishub_trainer_batch3_validation_v2'
$script:probeDbName = 'awf_hba_probe_regression'
$script:ownerName = 'awfishub_dev'
$script:runtimeName = 'awfishub_t_app'
$script:created = $false
$script:failureStage = ''
$script:databaseExists = $false
$script:nativeEvents = New-Object 'System.Collections.Generic.List[string]'

function Assert-Regression {
  param([string]$Name, [bool]$Condition)
  if (-not $Condition) { throw "Regression failed: $Name" }
  Write-Host "PASS: $Name"
}

$originalPreference = $ErrorActionPreference
function global:psql.exe {
  Write-Error 'FATAL: simulated PostgreSQL native stderr'
  $global:LASTEXITCODE = 17
}
try {
  $ErrorActionPreference = 'Stop'
  $native = Invoke-NativeCapture -FilePath 'psql.exe' -ArgumentList @('-X','-w','-d',$script:dbName)
  Assert-Regression 'native stderr is captured without terminating the diagnostic helper' ($native.ExitCode -eq 17 -and (@($native.Output | ForEach-Object { [string]$_ }) -join "`n") -match 'simulated PostgreSQL native stderr')
  Assert-Regression 'native helper restores ErrorActionPreference' ($ErrorActionPreference -ceq 'Stop')
} finally {
  Remove-Item Function:psql.exe -ErrorAction SilentlyContinue
  $ErrorActionPreference = $originalPreference
}

$nativeDbArgs = @('--host=127.0.0.1','--port=5432','--username=awfishub_dev','--owner=awfishub_dev',$script:dbName)
$echoArgs = @('-e','process.stdout.write(JSON.stringify(process.argv.slice(1)))','--') + $nativeDbArgs
$argumentResult = Invoke-NativeCapture -FilePath 'node.exe' -ArgumentList $echoArgs
if ($argumentResult.ExitCode -ne 0) { throw "Native argv capture failed: $(@($argumentResult.Output | ForEach-Object { [string]$_ }) -join ' ')" }
$observedArgs = (@($argumentResult.Output | ForEach-Object { [string]$_ }) -join '') | ConvertFrom-Json
$observedArgumentText = [String]::Join('~',[string[]]@($observedArgs))
$expectedArgumentText = [String]::Join('~',[string[]]$nativeDbArgs)
Assert-Regression 'PowerShell 5.1 splats actual native argument arrays intact' ($argumentResult.ExitCode -eq 0 -and $observedArgumentText -ceq $expectedArgumentText)

# Replace only the native boundary. The runner's real JSON parser, exit-code checker and sequence
# function remain under test. Each response models a representative PostgreSQL/createdb/Prisma/node result.
function Invoke-NativeCapture {
  param([string]$FilePath, [object[]]$ArgumentList)
  $argsText = @($ArgumentList | ForEach-Object { [string]$_ })
  $databaseIndex = [Array]::IndexOf($argsText, '-d')
  $database = if ($databaseIndex -ge 0 -and $databaseIndex + 1 -lt $argsText.Count) { $argsText[$databaseIndex + 1] } else { '' }
  $commandName = [IO.Path]::GetFileName($FilePath).ToLowerInvariant()
  $script:nativeEvents.Add("${commandName}:$database")
  if ($commandName -eq 'createdb.exe') {
    $script:created = $script:failureStage -ne 'create'
    if ($script:failureStage -eq 'create') { return [pscustomobject]@{ ExitCode = 1; Output = @('createdb: simulated create failure') } }
    return [pscustomobject]@{ ExitCode = 0; Output = @() }
  }
  if ($commandName -eq 'psql.exe') {
    $query = if ($argsText -contains '-c') { $argsText[[Array]::IndexOf($argsText,'-c') + 1] } else { '' }
    if ($database -eq 'postgres' -and $query -match "'exists'") {
      return [pscustomobject]@{ ExitCode = 0; Output = @((@{ exists = $script:databaseExists } | ConvertTo-Json -Compress)) }
    }
    if ($database -eq $script:dbName -and -not $script:created) {
      $script:nativeEvents.Add('ERROR: target connected before create')
      return [pscustomobject]@{ ExitCode = 2; Output = @('FATAL: database does not exist') }
    }
    if ($database -eq $script:dbName -and $argsText -contains '-f') {
      if ($script:failureStage -eq 'h1') { return [pscustomobject]@{ ExitCode = 1; Output = @('h1 prerequisite failed') } }
      return [pscustomobject]@{ ExitCode = 0; Output = @('h1 prerequisite applied') }
    }
    if ($database -eq $script:probeDbName) {
      if ($script:failureStage -eq 'pg_hba-broad-rule') { return [pscustomobject]@{ ExitCode = 2; Output = @('FATAL: database "awf_hba_probe_regression" does not exist') } }
      return [pscustomobject]@{ ExitCode = 2; Output = @('FATAL: no pg_hba.conf entry for host "127.0.0.1"') }
    }
    if ($query -match "'migrationTableExists'") {
      return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseName = $script:dbName; owner = $script:ownerName; isOwner = $true; migrationTableExists = $true } | ConvertTo-Json -Compress)) }
    }
    if ($query -match '_prisma_migrations') {
      return [pscustomobject]@{ ExitCode = 0; Output = @('[{"name":"migration_001","checksum":"representative-checksum","finished":true,"rolledBack":false}]') }
    }
    if ($query -match "'databaseName'") {
      if ($query -match "'currentUser',current_user") {
          if ($env:PGUSER -eq $script:runtimeName) {
            if ($script:failureStage -eq 'invalid-runtime-credentials') { return [pscustomobject]@{ ExitCode = 2; Output = @('FATAL: password authentication failed for user "awfishub_t_app"') } }
            if ($script:failureStage -eq 'pg_hba-rejection') { return [pscustomobject]@{ ExitCode = 2; Output = @('FATAL: pg_hba.conf rejects connection') } }
            return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseName = $script:dbName; currentUser = $script:runtimeName; sessionUser = $script:runtimeName } | ConvertTo-Json -Compress)) }
          }
        return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseName = $script:dbName; currentUser = $script:ownerName; schemaOwner = 'pg_database_owner'; canCreatePublicSchema = $true; serverPort = 5432; serverLoopback = $true; clientLoopback = $true; ssl = $false } | ConvertTo-Json -Compress)) }
      }
      return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseName = $script:dbName; currentUser = $script:runtimeName; sessionUser = $script:runtimeName; databaseOwner = $script:ownerName; serverPort = 5432; serverLoopback = $true; clientLoopback = $true; ssl = $false; canCreateDb = $false; canCreateRole = $false; isSuperuser = $false; canReplicate = $false; bypassRls = $false; schemaCreate = $false; appMembership = $true; operatorMembership = $false; systemMembership = $false; connectPrivilege = $true } | ConvertTo-Json -Compress)) }
    }
    if ($query -match "'databaseOwner'") {
      return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseOwner = $script:ownerName; publicConnect = $true; publicTemporary = $false; awfishubDatabaseGrants = $false } | ConvertTo-Json -Compress)) }
    }
    if ($query -match "'owner'" -and $database -eq $script:dbName) {
      return [pscustomobject]@{ ExitCode = 0; Output = @((@{ databaseName = $script:dbName; owner = $script:ownerName; isOwner = $true; migrationTableExists = $false } | ConvertTo-Json -Compress)) }
    }
    if ($query -match "'exists'") { return [pscustomobject]@{ ExitCode = 0; Output = @((@{ exists = $false } | ConvertTo-Json -Compress)) } }
    return [pscustomobject]@{ ExitCode = 0; Output = @('{}') }
  }
  if ($commandName -eq 'prisma.cmd') {
    if (($argsText -contains 'deploy') -and $script:failureStage -eq 'migration') { return [pscustomobject]@{ ExitCode = 1; Output = @('Prisma: simulated migration failure') } }
    if (($argsText -contains 'status') -and $script:failureStage -eq 'migration-status') { return [pscustomobject]@{ ExitCode = 1; Output = @('Prisma: simulated unresolved migration') } }
    return [pscustomobject]@{ ExitCode = 0; Output = @('Prisma: simulated success') }
  }
  if ($commandName -eq 'node.exe') {
    if ($script:failureStage -eq 'integration') { return [pscustomobject]@{ ExitCode = 1; Output = @('node: simulated integration test failure') } }
    return [pscustomobject]@{ ExitCode = 0; Output = @('node: simulated integration test success') }
  }
  throw "Unexpected native command in regression harness: $FilePath"
}

$environmentNames = @('DATABASE_URL','PGUSER','PGPASSWORD','AWFISHUB_TRAINER_PG_URL','AWFISHUB_TRAINER_RUNTIME_URL')
function Invoke-Scenario {
  param([string]$Name, [bool]$DatabaseExists = $false, [string]$FailureStage = '', [switch]$PreflightOnly)
  $script:created = $DatabaseExists
  $script:databaseExists = $DatabaseExists
  $script:failureStage = $FailureStage
  $script:nativeEvents = New-Object 'System.Collections.Generic.List[string]'
  $events = New-Object 'System.Collections.Generic.List[string]'
  $snapshot = @{}
  foreach ($envName in $environmentNames) { $snapshot[$envName] = [Environment]::GetEnvironmentVariable($envName,'Process') }
  $failed = $false; $failureMessage = $null
  try {
    Invoke-ValidationExecutionSequence `
      -CheckDatabaseAbsent {
        $events.Add('check-database')
        $env:PGUSER = $script:ownerName
        $env:DATABASE_URL = 'temporary-owner-url'; $env:PGPASSWORD = 'temporary-secret'
        $response = Invoke-PsqlJson -Query "SELECT json_build_object('exists', false)" -Database 'postgres'
        return [bool]$response.exists
      } `
      -InspectExistingDatabase {
        $events.Add('inspect-existing-history-and-owner')
        $existing = Invoke-PsqlJson -Query "SELECT json_build_object('migrationTableExists')" -Database $script:dbName
        if ($existing.migrationTableExists) {
          $history = @(Invoke-PsqlJson -Query 'SELECT migration_name, checksum FROM public."_prisma_migrations"' -Database $script:dbName)
          if ($history.Count -ne 1 -or $history[0].name -cne 'migration_001') { throw 'existing history inspection mismatch' }
        }
      } `
      -CreateDatabase {
        $events.Add('create-database')
        $null = Invoke-CheckedNativeCommand -FilePath 'createdb.exe' -ArgumentList $nativeDbArgs -FailureMessage 'database creation failed'
      } `
      -VerifyDatabaseOwnership {
        $events.Add('verify-database-owner')
        $response = Invoke-PsqlJson -Query "SELECT json_build_object('databaseName',current_database(),'currentUser',current_user)" -Database $script:dbName
        if ($response.databaseName -cne $script:dbName -or $response.currentUser -cne $script:ownerName) { throw 'database owner mismatch' }
      } `
      -ApplyDatabasePrerequisites {
        $events.Add('apply-h1-prerequisites')
        $null = Invoke-CheckedNativeCommand -FilePath 'psql.exe' -ArgumentList @('-d',$script:dbName,'-f','h1-revoke-public-temp.sql') -FailureMessage 'H1 failed'
      } `
      -VerifyDatabasePrerequisites {
        $events.Add('verify-database-prerequisites')
        $response = Invoke-PsqlJson -Query "SELECT json_build_object('databaseOwner', pg_get_userbyid(oid))" -Database $script:dbName
        if ($response.databaseOwner -cne $script:ownerName) { throw 'database prerequisite mismatch' }
      } `
      -VerifyRuntime {
        $events.Add('connect-runtime-to-created-target')
        $env:PGUSER = $script:runtimeName
        $response = Invoke-PsqlJson -Query "SELECT json_build_object('databaseName',current_database(),'currentUser',current_user)" -Database $script:dbName
        if ($response.databaseName -cne $script:dbName -or $response.currentUser -cne $script:runtimeName) { throw 'runtime identity mismatch' }
        $events.Add('verify-runtime-hba-scope')
        $hbaResponse = Invoke-ExpectedPsqlFailure -Database $script:probeDbName
        if ($hbaResponse.ExitCode -eq 0 -or $hbaResponse.Text -notmatch '(?i)no pg_hba\.conf entry|pg_hba\.conf rejects connection') { throw 'runtime pg_hba rule is not database-restricted' }
        $env:PGUSER = $script:ownerName
      } `
      -ApplyMigrations {
        $events.Add('apply-migrations')
        $null = Invoke-CheckedNativeCommand -FilePath 'prisma.cmd' -ArgumentList @('migrate','deploy') -FailureMessage 'migration failed'
      } `
      -VerifyMigrationHistory {
        $events.Add('verify-migration-history')
        $null = Invoke-CheckedNativeCommand -FilePath 'prisma.cmd' -ArgumentList @('migrate','status') -FailureMessage 'migration status failed'
      } `
      -RunIntegration {
        $events.Add('run-integration')
        $null = Invoke-CheckedNativeCommand -FilePath 'node.exe' -ArgumentList @('--test','academic-training.pg.test.ts') -FailureMessage 'integration failed'
      } `
      -PreflightOnly:$PreflightOnly
  } catch { $failed = $true; $failureMessage = $_.Exception.Message } finally {
    Restore-ProcessEnvironment -Names $environmentNames -Snapshot $snapshot
  }
  $eventArray = @($events)
  Assert-Regression "$Name restores process environment after completion/failure" (
    [Environment]::GetEnvironmentVariable('DATABASE_URL','Process') -ceq $snapshot['DATABASE_URL'] -and
    [Environment]::GetEnvironmentVariable('PGUSER','Process') -ceq $snapshot['PGUSER'] -and
    [Environment]::GetEnvironmentVariable('PGPASSWORD','Process') -ceq $snapshot['PGPASSWORD'] -and
    [Environment]::GetEnvironmentVariable('AWFISHUB_TRAINER_PG_URL','Process') -ceq $snapshot['AWFISHUB_TRAINER_PG_URL'] -and
    [Environment]::GetEnvironmentVariable('AWFISHUB_TRAINER_RUNTIME_URL','Process') -ceq $snapshot['AWFISHUB_TRAINER_RUNTIME_URL'])
  return [pscustomobject]@{ Failed = $failed; FailureMessage = $failureMessage; Events = $eventArray; NativeEvents = @($script:nativeEvents) }
}

function Set-SentinelEnvironment {
  $env:DATABASE_URL = 'original-owner-url'; $env:PGUSER = 'original-user'; $env:PGPASSWORD = 'original-secret'
  $env:AWFISHUB_TRAINER_PG_URL = 'original-test-url'; $env:AWFISHUB_TRAINER_RUNTIME_URL = 'original-runtime-url'
}

Set-SentinelEnvironment
$successful = Invoke-Scenario -Name 'database absent, creation, runtime auth, migrations, integration success'
if ($successful.Failed) { Write-Host "Simulated success failure: $($successful.FailureMessage)"; Write-Host "Stages: $($successful.Events -join ' | ')"; Write-Host "Native: $($successful.NativeEvents -join ' | ')" }
$expectedEvents = @('check-database','create-database','verify-database-owner','apply-h1-prerequisites','verify-database-prerequisites','connect-runtime-to-created-target','verify-runtime-hba-scope','apply-migrations','verify-migration-history','run-integration')
Assert-Regression 'successful full workflow reaches the integration suite' (-not $successful.Failed -and ($successful.Events -join '|') -ceq ($expectedEvents -join '|'))
Assert-Regression 'no native connection to the target occurs before createdb succeeds' ($successful.NativeEvents.IndexOf('psql.exe:awfishub_trainer_batch3_validation_v2') -gt $successful.NativeEvents.IndexOf('createdb.exe:'))
Assert-Regression 'valid runtime connection is after creation and H1 prerequisites' ($successful.Events.IndexOf('connect-runtime-to-created-target') -gt $successful.Events.IndexOf('verify-database-prerequisites'))

$alreadyExists = Invoke-Scenario -Name 'database already exists is inspected and preserved' -DatabaseExists $true
Assert-Regression 'existing target prevents create, runtime connect, migrations, and integration' ($alreadyExists.Failed -and ($alreadyExists.Events -join '|') -ceq 'check-database|inspect-existing-history-and-owner')
Assert-Regression 'existing target is never created or used for runtime integration' (-not ($alreadyExists.NativeEvents -match '^createdb\.exe:') -and -not ($alreadyExists.NativeEvents -match '^node\.exe:'))

$preflight = Invoke-Scenario -Name 'read-only preflight stops before database creation' -PreflightOnly
Assert-Regression 'read-only preflight never connects runtime to an absent target' (-not $preflight.Failed -and ($preflight.Events -join '|') -ceq 'check-database')

foreach ($case in @(
  @{ Name = 'database creation failure'; Failure = 'create'; StopAt = 'create-database' },
  @{ Name = 'invalid runtime credentials'; Failure = 'invalid-runtime-credentials'; StopAt = 'connect-runtime-to-created-target' },
  @{ Name = 'pg_hba rejection'; Failure = 'pg_hba-rejection'; StopAt = 'connect-runtime-to-created-target' },
  @{ Name = 'unrelated database accepted by broad pg_hba rule'; Failure = 'pg_hba-broad-rule'; StopAt = 'verify-runtime-hba-scope' },
  @{ Name = 'failed migration'; Failure = 'migration'; StopAt = 'apply-migrations' },
  @{ Name = 'failed migration status'; Failure = 'migration-status'; StopAt = 'verify-migration-history' },
  @{ Name = 'integration test failure'; Failure = 'integration'; StopAt = 'run-integration' }
)) {
  $scenario = Invoke-Scenario -Name $case.Name -FailureStage $case.Failure
  Assert-Regression "$($case.Name) returns a native failure and stops at its stage" ($scenario.Failed -and $scenario.Events[-1] -ceq $case.StopAt)
}

$runtimeValid = Invoke-Scenario -Name 'correct runtime credentials and successful migration/integration responses'
Assert-Regression 'successful native migration and integration responses complete the workflow' (-not $runtimeValid.Failed -and $runtimeValid.Events -contains 'apply-migrations' -and $runtimeValid.Events -contains 'run-integration')
Write-Host 'PASS: all local validation execution-order regressions passed; no PostgreSQL command was run.'
