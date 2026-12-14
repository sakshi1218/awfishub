$ErrorActionPreference = 'Stop'

$names = @('DATABASE_URL', 'DIRECT_URL', 'AWFISHUB_PG_TEST_URL', 'AWFISHUB_PG_TEST_APP_URL', 'PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'PRISMA_SCHEMA_ENGINE_BINARY', 'PRISMA_ENGINES_CHECKSUM_IGNORED')
$previous = @{}
foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$ownerPassword = $null
$runtimePassword = $null
$ownerUrl = $null
$runtimeUrl = $null

function ConvertTo-LocalPgUrl($credential, [string]$password) {
  $userPart = [Uri]::EscapeDataString($credential.UserName)
  $passwordPart = [Uri]::EscapeDataString($password)
  return "postgresql://${userPart}:${passwordPart}@localhost:5432/awfishub_migration_check?schema=public"
}

function Invoke-LocalPsql([string]$sql) {
  $result = $sql | & psql.exe -X -qAt -h localhost -p 5432 -U $env:PGUSER -d awfishub_migration_check -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw "Local PostgreSQL verification failed (psql exit $LASTEXITCODE)." }
  return [string]::Join([Environment]::NewLine, [string[]]@($result)).Trim()
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma/schema.prisma'))) { throw 'Run this script from the AWfisHub repository root.' }
  $ownerCredential = Get-Credential -UserName 'awfishub_dev' -Message 'Local migration-owner credential for localhost:5432/awfishub_migration_check'
  $runtimeCredential = Get-Credential -UserName 'awfishub_t_app' -Message 'Local restricted runtime credential for localhost:5432/awfishub_migration_check'
  if ($ownerCredential.UserName -cne 'awfishub_dev') { throw 'Owner login must be awfishub_dev.' }
  if ($runtimeCredential.UserName -cne 'awfishub_t_app') { throw 'Runtime login must be awfishub_t_app.' }

  $ownerPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ownerPtr) }
  finally { if ($ownerPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ownerPtr) } }
  $runtimePtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($runtimeCredential.Password)
  try { $runtimePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($runtimePtr) }
  finally { if ($runtimePtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($runtimePtr) } }

  $ownerUrl = ConvertTo-LocalPgUrl $ownerCredential $ownerPassword
  $runtimeUrl = ConvertTo-LocalPgUrl $runtimeCredential $runtimePassword
  $env:DATABASE_URL = $ownerUrl
  $env:DIRECT_URL = $ownerUrl
  $env:AWFISHUB_PG_TEST_URL = $ownerUrl
  $env:AWFISHUB_PG_TEST_APP_URL = $runtimeUrl
  $env:PGHOST = 'localhost'
  $env:PGPORT = '5432'
  $env:PGDATABASE = 'awfishub_migration_check'
  $env:PGUSER = 'awfishub_dev'
  $env:PGPASSWORD = $ownerPassword
  $env:PRISMA_SCHEMA_ENGINE_BINARY = Join-Path (Get-Location) 'node_modules/@prisma/engines/schema-engine-windows.exe'
  $env:PRISMA_ENGINES_CHECKSUM_IGNORED = '1'

  $identity = Invoke-LocalPsql "SELECT current_database() || '|' || current_user || '|' || inet_server_port()::text;"
  if ($identity -cne 'awfishub_migration_check|awfishub_dev|5432') { throw 'Connected database identity did not match the required local target.' }

  foreach ($variable in @('DATABASE_URL', 'DIRECT_URL')) {
    $deploymentTarget = [Uri]([Environment]::GetEnvironmentVariable($variable, 'Process'))
    if ($deploymentTarget.Scheme -notin @('postgres', 'postgresql') -or
        $deploymentTarget.Host -notin @('localhost', '127.0.0.1', '::1') -or
        $deploymentTarget.Port -ne 5432 -or
        $deploymentTarget.AbsolutePath -cne '/awfishub_migration_check' -or
        [Uri]::UnescapeDataString($deploymentTarget.UserInfo.Split(':')[0]) -cne 'awfishub_dev') {
      throw "$variable does not target the verified local migration database; refusing deployment."
    }
  }
  if (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma.config.ts')) {
    throw 'Unexpected prisma.config.ts is present. Inspect its datasource and environment loading before deployment.'
  }

  $history = Invoke-LocalPsql "SELECT migration_name || '|' || checksum FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;"
  $migrationRows = @($history -split "`r?`n" | Where-Object { $_ })
  $baselineCount = $migrationRows.Count
  if ($baselineCount -notin @(32, 33)) { throw "Expected 32 applied migrations before migration 33 (or 33 for a rerun); found $baselineCount." }
  $appliedNames = @($migrationRows | ForEach-Object { $_.Split('|', 2)[0] })
  $localNames = @(Get-ChildItem -LiteralPath (Join-Path (Get-Location) 'prisma/migrations') -Directory | ForEach-Object { $_.Name } | Sort-Object)
  if ($localNames.Count -ne 33) { throw "Expected exactly 33 local migration directories, found $($localNames.Count); refusing to deploy other pending migrations." }
  if ('20261217100000_founder_employee_email_correction' -notin $localNames) { throw 'Migration 33 directory is missing locally.' }
  $pendingNames = @($localNames | Where-Object { $_ -notin $appliedNames })
  if ($baselineCount -eq 32 -and ($pendingNames.Count -ne 1 -or $pendingNames[0] -cne '20261217100000_founder_employee_email_correction')) {
    throw "The only pending local migration must be 20261217100000_founder_employee_email_correction; found: $($pendingNames -join ', ')."
  }
  if ($baselineCount -eq 33 -and $pendingNames.Count -ne 0) { throw "Unexpected pending migration directories: $($pendingNames -join ', ')." }
  $unresolved = Invoke-LocalPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE finished_at IS NULL AND rolled_back_at IS NULL;"
  if ($unresolved -cne '0') { throw "Found $unresolved unresolved failed migration record(s); inspect migration state before continuing." }

  foreach ($row in $migrationRows) {
    $parts = $row.Split('|', 2)
    $migrationName = $parts[0]
    $localFile = Join-Path (Get-Location) "prisma/migrations/$migrationName/migration.sql"
    if (-not (Test-Path -LiteralPath $localFile)) { throw "Applied migration file is missing locally: $migrationName." }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $localChecksum = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($localFile))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    if ($localChecksum -cne $parts[1]) { throw "Applied migration checksum mismatch: $migrationName." }
  }

  $duplicateGroupsBeforeDeploy = Invoke-LocalPsql 'SELECT count(*) FROM (SELECT lower(btrim("email")) FROM public."Employee" GROUP BY lower(btrim("email")) HAVING count(*) > 1) duplicates;'
  if ($duplicateGroupsBeforeDeploy -cne '0') { throw "Found $duplicateGroupsBeforeDeploy normalized duplicate email group(s); refusing deployment or tests." }

  if ($baselineCount -eq 32) {
    & (Join-Path (Get-Location) 'node_modules/.bin/prisma.cmd') migrate deploy
    if ($LASTEXITCODE -ne 0) { throw "Prisma migration deploy failed with exit code $LASTEXITCODE." }
  } else {
    $has33 = $migrationRows | Where-Object { $_.StartsWith('20261217100000_founder_employee_email_correction|') }
    if (-not $has33) { throw '33 successful records exist but migration 33 is missing from history.' }
  }

  $env:PGUSER = 'awfishub_dev'
  $env:PGPASSWORD = $ownerPassword
  $postHistory = Invoke-LocalPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  if ($postHistory -cne '33') { throw "Migration verification expected 33 successful records, found $postHistory." }
  $post33 = Invoke-LocalPsql "SELECT count(*) FROM public.`"_prisma_migrations`" WHERE migration_name='20261217100000_founder_employee_email_correction' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  if ($post33 -cne '1') { throw 'Migration 33 is not successfully applied.' }
  $index33 = Invoke-LocalPsql "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='Employee' AND indexname='Employee_email_lower_btrim_key';"
  if ($index33 -cne '1') { throw 'Migration 33 normalized email unique index is missing.' }

  # G5's database marker is owner-written. Provision only after the exact local target was verified.
  $markerValidSql = 'SELECT (count(*) = 1 AND bool_and("environment" = ''development'' AND "projectRef" = ''local-awfishub-migration-check'') AND public.awfishub_is_development()) IS TRUE FROM public."DeploymentEnvironment";'
  $markerValid = Invoke-LocalPsql $markerValidSql
  if ($markerValid -cne 't') {
    $markerAbsent = Invoke-LocalPsql 'SELECT count(*) = 0 FROM public."DeploymentEnvironment";'
    if ($markerAbsent -cne 't') { throw 'DeploymentEnvironment contains a non-local or non-development marker; refusing to alter it or run tests.' }
    $null = Invoke-LocalPsql "INSERT INTO public.`"DeploymentEnvironment`" (`"id`",`"environment`",`"projectRef`") VALUES (1,'development','local-awfishub-migration-check');"
    $markerValid = Invoke-LocalPsql $markerValidSql
    if ($markerValid -cne 't') { throw 'Local development marker was not verified and awfishub_is_development() is not true.' }
  }

  $historyAfter = Invoke-LocalPsql "SELECT migration_name || '|' || checksum FROM public.`"_prisma_migrations`" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;"
  $verifiedRows = @($historyAfter -split "`r?`n" | Where-Object { $_ })
  if ($verifiedRows.Count -ne 33) { throw "Expected 33 successful migrations before integration tests, found $($verifiedRows.Count)." }
  foreach ($row in $verifiedRows) {
    $parts = $row.Split('|', 2)
    $file = Join-Path (Get-Location) "prisma/migrations/$($parts[0])/migration.sql"
    if (-not (Test-Path -LiteralPath $file)) { throw "Applied migration file is missing locally: $($parts[0])." }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $checksum = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($file))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    if ($checksum -cne $parts[1]) { throw "Applied migration checksum mismatch: $($parts[0])." }
  }

  $testOutput = & node.exe --import tsx --test --test-concurrency=1 --test-reporter=tap src/lib/ops/employee-email-correction.pg.test.ts 2>&1
  $testOutput | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw "Employee email correction PostgreSQL tests failed with exit code $LASTEXITCODE." }
  $tap = [string]::Join([Environment]::NewLine, [string[]]@($testOutput))
  foreach ($expectation in @(@{ Name = 'tests'; Expected = '5' }, @{ Name = 'pass'; Expected = '5' }, @{ Name = 'fail'; Expected = '0' }, @{ Name = 'skipped'; Expected = '0' })) {
    $match = [regex]::Match($tap, "(?m)^# $($expectation.Name) ([0-9]+)\s*$")
    if (-not $match.Success -or $match.Groups[1].Value -cne $expectation.Expected) {
      throw "PostgreSQL test summary mismatch for $($expectation.Name); expected $($expectation.Expected)."
    }
  }
} finally {
  foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
  $ownerPassword = $null
  $runtimePassword = $null
  $ownerUrl = $null
  $runtimeUrl = $null
}
