param(
  [ValidateSet('DryRun', 'Execute')]
  [string]$Mode = 'DryRun',
  [string]$Confirmation = ''
)

$ErrorActionPreference = 'Stop'
$requiredConfirmation = 'RECONCILE LOCAL QA FIXTURES'
$saved = @{}
foreach ($name in @('AWFISHUB_PG_TEST_URL', 'PGPASSWORD')) {
  $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$ownerPassword = $null
$ownerUrl = $null

function New-LocalOwnerUrl([string]$userName, [string]$password) {
  $userPart = [Uri]::EscapeDataString($userName)
  $passwordPart = [Uri]::EscapeDataString($password)
  return "postgresql://${userPart}:${passwordPart}@localhost:5432/awfishub_migration_check?schema=public"
}

function Invoke-Reconciliation([string]$ModeName, [string]$PlanHash = '') {
  $arguments = @('--import', 'tsx', 'scripts/qa/reconcile-local-email-fixtures.ts', '--mode', $ModeName)
  if ($PlanHash) { $arguments += @('--expected-plan-hash', $PlanHash) }
  $stderrPath = [IO.Path]::GetTempFileName()
  try {
    # Windows PowerShell 5.1 may wrap native stderr as error records.
    # Capture those records and use the native exit code explicitly.
    $previousPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      $PSNativeCommandUseErrorActionPreference = $false
      $stdoutLines = & node.exe @arguments 2> $stderrPath
      $exitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $previousPreference
    }
    $stderrText = ''
    if (Test-Path -LiteralPath $stderrPath) {
      $stderrText = [string](Get-Content -LiteralPath $stderrPath -Raw)
    }
    $safeStderr = $stderrText -replace '(?i)postgres(?:ql)?://[^\s"'']+', '[redacted database URL]' `
      -replace '(?i)awl_[A-Za-z0-9_-]+', '[redacted token]' `
      -replace '(?i)(password|secret|token)=([^\s&]+)', '$1=[redacted]'
    $safeStderr = ($safeStderr -join "`n").Trim()
    if ($safeStderr) {
      Write-Warning "Reconciliation helper diagnostic: $safeStderr"
    }
    if ($exitCode -ne 0) {
      throw "Local fixture reconciliation exited with code $exitCode. Check the diagnostics above before retrying."
    }
    $text = ($stdoutLines -join [Environment]::NewLine).Trim()
    if (-not $text) { throw 'Reconciliation helper returned empty stdout; stopping.' }
    # ConvertFrom-Json -Depth is not supported in Windows PowerShell 5.1.
    try { $parsed = ConvertFrom-Json -InputObject $text -ErrorAction Stop }
    catch { throw "Reconciliation helper stdout was not one valid JSON document ($($_.Exception.GetType().Name)); diagnostics, if any, were reported separately. Stopping." }
    return @{ Text = $text; Data = $parsed }
  } finally {
    Remove-Item -LiteralPath $stderrPath -Force -ErrorAction SilentlyContinue
  }
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path (Get-Location) 'prisma/schema.prisma'))) {
    throw 'Run this script from the AWfisHub repository root.'
  }
  if ($Mode -eq 'Execute' -and $Confirmation -cne $requiredConfirmation) {
    throw "Execute mode requires -Confirmation '$requiredConfirmation'."
  }
  $ownerCredential = Get-Credential -UserName 'awfishub_dev' -Message 'Local owner for localhost:5432/awfishub_migration_check only'
  if ($ownerCredential.UserName -cne 'awfishub_dev') { throw 'Owner login must be awfishub_dev.' }
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerCredential.Password)
  try { $ownerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }
  $ownerUrl = New-LocalOwnerUrl $ownerCredential.UserName $ownerPassword
  $env:AWFISHUB_PG_TEST_URL = $ownerUrl

  $plan = Invoke-Reconciliation 'dry-run'
  Write-Output $plan.Text
  if ($Mode -eq 'DryRun') { return }
  # Fail closed if the helper does not supply the expected plan fields.
  if ($null -eq $plan.Data -or -not $plan.Data.PSObject.Properties['blockers'] -or
      $null -eq $plan.Data.blockers -or -not $plan.Data.PSObject.Properties['recordCount'] -or
      $null -eq $plan.Data.recordCount -or -not $plan.Data.PSObject.Properties['planHash']) {
    throw 'Dry-run plan is missing required fields. No backup or database changes were made.'
  }
  if (@($plan.Data.blockers).Count -gt 0) {
    throw 'Dry-run contains unresolved provenance or safety blockers. No backup or database changes were made.'
  }
  if ($plan.Data.recordCount -eq 0) {
    Write-Host 'No normalized duplicate groups remain; no changes are needed.'
    return
  }
  if ([string]::IsNullOrWhiteSpace([string]$plan.Data.planHash)) {
    throw 'Dry-run plan hash is missing. No backup or database changes were made.'
  }

  $backupRoot = Join-Path $env:LOCALAPPDATA 'AWfisHub\local-db-backups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
  $backupSuffix = [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $backupPath = Join-Path $backupRoot ("awfishub_migration_check-before-fixture-reconcile-{0}-{1}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $backupSuffix)
  $backupCredential = Get-Credential -UserName 'postgres' -Message 'Authorized local backup identity for localhost:5432/awfishub_migration_check (must be able to bypass forced RLS)'
  if ([string]::IsNullOrWhiteSpace($backupCredential.UserName) -or $backupCredential.UserName -notmatch '^[a-z_][a-z0-9_]{0,62}$') {
    throw 'Backup login must be a plain local PostgreSQL role name.'
  }
  $backupPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($backupCredential.Password)
  try { $backupPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($backupPointer) }
  finally { if ($backupPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($backupPointer) } }
  $env:PGPASSWORD = $backupPassword
  $pgDumpPath = (Get-Command pg_dump.exe -ErrorAction Stop).Source
  $pgRestorePath = (Get-Command pg_restore.exe -ErrorAction Stop).Source
  $pgDumpArgs = @(
    '--format=custom', '--no-owner', '--no-acl',
    '--host=localhost', '--port=5432', "--username=$($backupCredential.UserName)",
    '--dbname=awfishub_migration_check', '--file', $backupPath
  )
  $dumpStderrPath = [IO.Path]::GetTempFileName()
  try {
    $null = & $pgDumpPath @pgDumpArgs 2> $dumpStderrPath
    $dumpExitCode = $LASTEXITCODE
    $dumpStderr = if (Test-Path -LiteralPath $dumpStderrPath) { Get-Content -LiteralPath $dumpStderrPath -Raw } else { '' }
  } finally {
    Remove-Item -LiteralPath $dumpStderrPath -Force -ErrorAction SilentlyContinue
  }
  $safeDumpStderr = $dumpStderr -replace '(?i)postgres(?:ql)?://[^\s"'']+', '[redacted database URL]' `
    -replace '(?i)(password|secret|token)=([^\s&]+)', '$1=[redacted]'
  if ($dumpExitCode -ne 0) {
    throw "Local pg_dump failed with exit code $dumpExitCode. $($safeDumpStderr.Trim()) Cleanup did not run."
  }
  if (-not (Test-Path -LiteralPath $backupPath -PathType Leaf)) {
    throw 'pg_dump exited successfully but the backup file is missing. Cleanup did not run.'
  }
  if ((Get-Item -LiteralPath $backupPath).Length -le 0) {
    throw 'pg_dump created an empty backup file. Cleanup did not run.'
  }

  $restoreArgs = @('--list', $backupPath)
  $restoreStderrPath = [IO.Path]::GetTempFileName()
  try {
    $archiveList = & $pgRestorePath @restoreArgs 2> $restoreStderrPath
    $restoreExitCode = $LASTEXITCODE
    $restoreStderr = if (Test-Path -LiteralPath $restoreStderrPath) { Get-Content -LiteralPath $restoreStderrPath -Raw } else { '' }
  } finally {
    Remove-Item -LiteralPath $restoreStderrPath -Force -ErrorAction SilentlyContinue
  }
  $safeRestoreStderr = $restoreStderr -replace '(?i)postgres(?:ql)?://[^\s"'']+', '[redacted database URL]' `
    -replace '(?i)(password|secret|token)=([^\s&]+)', '$1=[redacted]'
  if ($restoreExitCode -ne 0 -or @($archiveList).Count -eq 0) {
    throw "pg_restore could not read the backup archive (exit code $restoreExitCode). $($safeRestoreStderr.Trim()) Cleanup did not run."
  }
  if (-not ($archiveList | Where-Object { $_ -match 'TABLE DATA\s+public\s+EmployeeInvitationDelivery' })) {
    throw 'Verified archive is missing EmployeeInvitationDelivery table data. Cleanup did not run.'
  }
  Write-Host "Local backup created and archive-verified: $backupPath"

  $execution = Invoke-Reconciliation 'execute' $plan.Data.planHash
  Write-Output $execution.Text
} finally {
  foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $ownerPassword = $null
  $backupPassword = $null
  $ownerUrl = $null
}
