Set-StrictMode -Version Latest

function Get-CounselorSha256Text([string]$Text) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { ([BitConverter]::ToString($sha.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($Text))).Replace('-','')).ToLowerInvariant() }
  finally { $sha.Dispose() }
}

function New-CounselorRenderedMigration {
  param(
    [Parameter(Mandatory)][string]$Name,
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][string]$PinnedSha256,
    [Parameter(Mandatory)][ValidateSet('awfishub_runtime')][string]$HostedRuntimeRole
  )
  $actualHash = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualHash -cne $PinnedSha256.ToLowerInvariant()) { throw "Original migration checksum mismatch: $Name." }
  $source = [IO.File]::ReadAllText($Path)
  $expectedOccurrences = switch ($Name) {
    '20261223100000_counselor_batch1_inquiries' { 0 }
    '20261223110000_counselor_actor_helper_execute' { 3 }
    '20261224100000_counselor_batch2_operations' { 4 }
    default { throw "Unexpected migration in Counselor reconciliation: $Name." }
  }
  $oldToken = "'awfishub_t_app'"
  $actualOccurrences = [regex]::Matches($source, [regex]::Escape($oldToken)).Count
  if ($actualOccurrences -ne $expectedOccurrences) { throw "Unexpected SQL substitutions in $Name; expected $expectedOccurrences runtime-role assertions, found $actualOccurrences." }
  $rendered = if ($expectedOccurrences -gt 0) { $source.Replace($oldToken, "'$HostedRuntimeRole'") } else { $source }
  $expectedRendered = if ($expectedOccurrences -gt 0) { $source.Replace($oldToken, "'$HostedRuntimeRole'") } else { $source }
  if ($rendered -cne $expectedRendered) { throw "Rendered SQL contains changes outside the approved runtime-role assertions: $Name." }
  $diff = @()
  if ($expectedOccurrences -gt 0) {
    $lines = $source -split "`r?`n"; $lineNumber = 0
    foreach ($line in $lines) {
      $lineNumber++
      if ($line.Contains($oldToken)) { $diff += [pscustomobject]@{ Line = $lineNumber; Before = $line; After = $line.Replace($oldToken, "'$HostedRuntimeRole'") } }
    }
  }
  [pscustomobject]@{
    Name = $Name; OriginalSha256 = $actualHash; RenderedSha256 = Get-CounselorSha256Text $rendered
    SourceText = $source; RenderedText = $rendered; SubstitutionCount = $expectedOccurrences
    Substitution = if ($expectedOccurrences) { "$oldToken -> '$HostedRuntimeRole'" } else { $null }
    Diff = @($diff)
  }
}

function Assert-CounselorHostedRuntime {
  param([Parameter(Mandatory)]$Role)
  $expected = @{
    role_name = 'awfishub_runtime'; role_exists = $true; can_login = $true; inherits = $true
    is_superuser = $false; bypass_rls = $false; member_of_app = $true
  }
  foreach ($key in $expected.Keys) {
    if ($Role.$key -cne $expected[$key]) { throw "Hosted runtime contract failed for $key; expected $($expected[$key]), found $($Role.$key)." }
  }
}

function ConvertFrom-CounselorMigrationHistoryText {
  param([AllowEmptyString()][string]$Text)
  $rows = [System.Collections.Generic.List[object]]::new()
  foreach ($line in @($Text -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })) {
    $parts = $line -split "`t", 3
    if ($parts.Count -ne 3 -or [string]::IsNullOrWhiteSpace($parts[0]) -or [string]::IsNullOrWhiteSpace($parts[1])) {
      throw 'Migration history query returned a malformed row.'
    }
    $state = $parts[2]
    if ($state -cnotin @('SUCCESS','ROLLED_BACK','UNRESOLVED','INVALID')) { throw 'Migration history query returned an unknown state.' }
    $rows.Add([pscustomobject]@{
      Name = $parts[0]; Checksum = $parts[1]
      Finished = $state -eq 'SUCCESS' -or $state -eq 'INVALID'
      RolledBack = $state -eq 'ROLLED_BACK' -or $state -eq 'INVALID'
      Malformed = $state -eq 'INVALID'
    })
  }
  return $rows.ToArray()
}

function Assert-CounselorBackupListing {
  param([Parameter(Mandatory)][string[]]$Listing)
  # PowerShell's array -notmatch returns all nonmatching lines; negate the
  # positive array match explicitly to test whether the required record exists.
  if (-not ($Listing -match 'TABLE public _prisma_migrations') -or -not ($Listing -match 'TABLE public TrainingSession')) {
    throw 'Backup archive is unreadable or does not contain the required baseline tables.'
  }
}

function Get-CounselorExpectedConstraintNames {
  param([Parameter(Mandatory)][string]$MigrationSql)
  $names = [System.Collections.Generic.List[string]]::new()
  foreach ($match in [regex]::Matches($MigrationSql, '(?im)CONSTRAINT\s+"([^"]+)"')) { $names.Add($match.Groups[1].Value) }
  foreach ($tableMatch in [regex]::Matches($MigrationSql, '(?ims)CREATE\s+TABLE\s+public\."(?<table>[^"]+)"\s*\((?<body>.*?)^\);')) {
    $table = $tableMatch.Groups['table'].Value
    $names.Add("${table}_pkey")
    foreach ($line in ($tableMatch.Groups['body'].Value -split '\r?\n')) {
      if ($line -match '^\s*"(?<column>[^"]+)"(?<definition>.*)$') {
        $column = $Matches['column']; $definition = $Matches['definition']
        if ($definition -match '\bCHECK\s*\(') { $names.Add("${table}_${column}_check") }
        if ($definition -match '\bREFERENCES\b') { $names.Add("${table}_${column}_fkey") }
        if ($definition -match '\bUNIQUE\b') { $names.Add("${table}_${column}_key") }
      }
    }
  }
  return @($names | Sort-Object -Unique)
}

function Assert-CounselorMigrationHistory {
  param(
    [Parameter(Mandatory)][array]$Rows,
    [Parameter(Mandatory)][array]$ExpectedSources,
    [Parameter(Mandatory)][string[]]$AllowedRollbacks,
    [Parameter(Mandatory)][int]$ExpectedSuccessfulCount
  )
  $successful = @($Rows | Where-Object { $_.Finished -eq $true -and $_.RolledBack -eq $false })
  $unresolved = @($Rows | Where-Object { $_.Finished -eq $false -and $_.RolledBack -eq $false })
  $rolledBack = @($Rows | Where-Object { $_.RolledBack -eq $true })
  $invalid = @($Rows | Where-Object { ($_.Finished -and $_.RolledBack) -or ((-not $_.Finished) -and (-not $_.RolledBack) -and $_.Malformed) })
  if ($unresolved.Count) { throw "Found $($unresolved.Count) unresolved migration record(s)." }
  if ($invalid.Count) { throw 'Migration history contains an invalid state.' }
  $rollbackNames = @($rolledBack | ForEach-Object Name | Sort-Object)
  $allowedNames = @($AllowedRollbacks | Sort-Object)
  if (@(Compare-Object -ReferenceObject $allowedNames -DifferenceObject $rollbackNames).Count) { throw 'Migration history contains unexpected or missing approved rollback records.' }
  if ($successful.Count -ne $ExpectedSuccessfulCount) { throw "Expected $ExpectedSuccessfulCount successful migrations; found $($successful.Count)." }
  $sources = @($ExpectedSources | Select-Object -First $ExpectedSuccessfulCount)
  $expectedNames = @($sources | ForEach-Object Name | Sort-Object)
  $actualNames = @($successful | ForEach-Object Name | Sort-Object)
  if (@(Compare-Object -ReferenceObject $expectedNames -DifferenceObject $actualNames).Count) { throw 'Successful migration names do not match the expected source history.' }
  foreach ($source in $sources) {
    $hit = @($successful | Where-Object Name -CEQ $source.Name)
    if ($hit.Count -ne 1 -or $hit[0].Checksum.ToLowerInvariant() -cne $source.Hash.ToLowerInvariant()) { throw "Successful migration checksum mismatch: $($source.Name)." }
  }
  [pscustomobject]@{ Successful = $successful.Count; Unresolved = 0; Rollbacks = $rollbackNames }
}

function Get-CounselorReconciliationPlan {
  param([ValidateSet('ABSENT','EXACT','PARTIAL')][string]$SchemaState,[string[]]$ExpectedMigrationNames,[string[]]$SuccessfulMigrationNames,[switch]$Resume)
  $expected = @($ExpectedMigrationNames)
  $successful = @($SuccessfulMigrationNames)
  if ($SchemaState -eq 'PARTIAL') { throw 'Schema is partial; stop and inspect manually.' }
  if ($SchemaState -eq 'ABSENT') {
    if ($Resume) { throw 'Resume refused: the complete rendered schema is absent; migration SQL will not be reapplied.' }
    if ($successful.Count -ne 41) { throw 'Cannot apply: the source migration baseline is not exactly 41 successful rows.' }
    return [pscustomobject]@{ Action = 'APPLY'; Register = @($expected | Select-Object -Skip 41) }
  }
  if ($successful.Count -lt 41 -or $successful.Count -gt 44) { throw 'Resume refused: history is outside the expected 41-to-44 migration range.' }
  $prefix = @($expected | Select-Object -First $successful.Count)
  if (@(Compare-Object -ReferenceObject $prefix -DifferenceObject $successful).Count) { throw 'Resume refused: successful migration history is not an exact prefix.' }
  [pscustomobject]@{ Action = if ($successful.Count -eq 44) { 'COMPLETE' } else { 'REGISTER' }; Register = @($expected | Select-Object -Skip $successful.Count) }
}

function Assert-CounselorTransactionExit([int]$ExitCode) {
  if ($ExitCode -ne 0) { throw "Rendered migration transaction failed (psql exit $ExitCode); no migration history registration is permitted." }
}

function Assert-CounselorPostDeploySnapshot {
  param([Parameter(Mandatory)]$Snapshot)
  foreach ($property in @('SchemaExact','ConstraintsExact','IndexesExact','TriggersExact','FunctionsExact','PoliciesExact','GrantsExact','RlsEnabled','FunctionsInvoker','PublicExecuteRevoked','RuntimeContract','RuntimePrivileges','WorkspaceContractsPreserved')) {
    if ($Snapshot.$property -cne $true) { throw "Post-deployment Counselor verification failed: $property." }
  }
  if ($Snapshot.CounselorPermissionCount -ne 15) { throw 'Post-deployment Counselor permission count is not 15.' }
}

function Get-CounselorManifestDigest($Manifest) {
  $copy = [ordered]@{}
  if ($Manifest -is [System.Collections.IDictionary]) {
    foreach ($key in $Manifest.Keys) { if ($key -cne 'ManifestSha256') { $copy[$key] = $Manifest[$key] } }
  } else {
    foreach ($property in $Manifest.PSObject.Properties) { if ($property.Name -cne 'ManifestSha256') { $copy[$property.Name] = $property.Value } }
  }
  Get-CounselorSha256Text (ConvertTo-Json -InputObject $copy -Depth 20 -Compress)
}

function Set-CounselorManifestProperty {
  param(
    [Parameter(Mandatory)]$Manifest,
    [Parameter(Mandatory)][string]$Name,
    [Parameter(Mandatory)]$Value,
    [switch]$RequireSame,
    [switch]$IfAbsent
  )
  if ($Manifest -is [System.Collections.IDictionary]) {
    if ($Manifest.Contains($Name)) {
      if ($IfAbsent) { return }
      if ($RequireSame -and $Manifest[$Name] -cne $Value) { throw "Manifest evidence conflict for $Name; existing evidence was preserved." }
      if (-not $RequireSame) { $Manifest[$Name] = $Value }
      return
    }
    $Manifest[$Name] = $Value
    return
  }
  $property = $Manifest.PSObject.Properties[$Name]
  if ($null -ne $property) {
    if ($IfAbsent) { return }
    if ($RequireSame -and $property.Value -cne $Value) { throw "Manifest evidence conflict for $Name; existing evidence was preserved." }
    if (-not $RequireSame) { $property.Value = $Value }
    return
  }
  $Manifest | Add-Member -MemberType NoteProperty -Name $Name -Value $Value -ErrorAction Stop
}

function Save-CounselorManifestAtomic {
  param([Parameter(Mandatory)][string]$Path,[Parameter(Mandatory)]$Manifest)
  Set-CounselorManifestProperty -Manifest $Manifest -Name 'ManifestSha256' -Value (Get-CounselorManifestDigest $Manifest)
  $temporary = "$Path.tmp"
  try {
    [IO.File]::WriteAllText($temporary,(ConvertTo-Json -InputObject $Manifest -Depth 20),[Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temporary -Destination $Path -Force
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue }
  }
}

function Invoke-CounselorManifestResumeFlow {
  param(
    [Parameter(Mandatory)]$Manifest,
    [Parameter(Mandatory)][ValidateSet('EXACT')][string]$SchemaState,
    [Parameter(Mandatory)][string[]]$ExpectedMigrationNames,
    [Parameter(Mandatory)][string[]]$SuccessfulMigrationNames,
    [Parameter(Mandatory)][scriptblock]$RegisterMigration,
    [Parameter(Mandatory)][scriptblock]$VerifyFinal,
    [Parameter(Mandatory)][scriptblock]$SaveManifest,
    [switch]$VerifyOnly
  )
  if ($Manifest.State -notin @('Prepared','SqlCommitted','Registering','Completed')) { throw "Manifest state $($Manifest.State) cannot be resumed." }
  $plan = Get-CounselorReconciliationPlan -SchemaState $SchemaState -ExpectedMigrationNames $ExpectedMigrationNames -SuccessfulMigrationNames $SuccessfulMigrationNames -Resume
  $registered = @($Manifest.RegisteredMigrationNames)
  if (@($registered | Where-Object { $_ -notin $ExpectedMigrationNames }).Count) { throw 'Manifest registration progress contains an unexpected migration.' }
  if (@($registered | Where-Object { $_ -notin $SuccessfulMigrationNames }).Count) { throw 'Manifest claims a migration registration that is absent from verified history.' }
  if ($VerifyOnly -and $plan.Action -ne 'COMPLETE') { throw 'VerifyOnly requires complete 44-migration history.' }
  if (-not $VerifyOnly) {
    foreach ($name in $plan.Register) {
      & $RegisterMigration $name
      Set-CounselorManifestProperty -Manifest $Manifest -Name 'RegisteredMigrationNames' -Value (@($Manifest.RegisteredMigrationNames) + $name)
      Set-CounselorManifestProperty -Manifest $Manifest -Name 'State' -Value 'Registering'
      & $SaveManifest $Manifest
    }
  }
  & $VerifyFinal $Manifest
  Set-CounselorManifestProperty -Manifest $Manifest -Name 'State' -Value 'Completed'
  Set-CounselorManifestProperty -Manifest $Manifest -Name 'CompletedAtUtc' -Value ([DateTime]::UtcNow.ToString('o')) -IfAbsent
  & $SaveManifest $Manifest
  return [pscustomobject]@{ Action = $plan.Action; Registered = @($plan.Register); State = $Manifest.State }
}

function Assert-CounselorManifest($Manifest) {
  if ($Manifest.ProjectRef -cne 'dvhunjdjfvowkbtmmvsf' -or $Manifest.HostedRuntimeRole -cne 'awfishub_runtime') { throw 'Reconciliation manifest target mismatch.' }
  if ((Get-CounselorManifestDigest $Manifest) -cne $Manifest.ManifestSha256) { throw 'Reconciliation manifest digest mismatch.' }
}

Export-ModuleMember -Function Get-CounselorSha256Text,New-CounselorRenderedMigration,Assert-CounselorHostedRuntime,ConvertFrom-CounselorMigrationHistoryText,Assert-CounselorBackupListing,Get-CounselorExpectedConstraintNames,Assert-CounselorMigrationHistory,Get-CounselorReconciliationPlan,Assert-CounselorTransactionExit,Assert-CounselorPostDeploySnapshot,Get-CounselorManifestDigest,Set-CounselorManifestProperty,Save-CounselorManifestAtomic,Invoke-CounselorManifestResumeFlow,Assert-CounselorManifest
