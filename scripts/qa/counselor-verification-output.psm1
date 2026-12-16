Set-StrictMode -Version 2.0

function ConvertTo-WindowsArgument([AllowEmptyString()][string]$Value) {
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  $builder = [System.Text.StringBuilder]::new()
  [void]$builder.Append('"')
  $slashes = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq '\') { $slashes++; continue }
    if ($character -eq '"') {
      if ($slashes -gt 0) { [void]$builder.Append(('\' * ($slashes * 2))) }
      [void]$builder.Append('\"')
      $slashes = 0
      continue
    }
    if ($slashes -gt 0) { [void]$builder.Append(('\' * $slashes)); $slashes = 0 }
    [void]$builder.Append($character)
  }
  if ($slashes -gt 0) { [void]$builder.Append(('\' * ($slashes * 2))) }
  [void]$builder.Append('"')
  return $builder.ToString()
}

function Invoke-NativeCapture {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][string]$FilePath,
    [Parameter(Mandatory=$true)][AllowEmptyCollection()][object[]]$ArgumentList
  )
  $previousPreference = $ErrorActionPreference
  $process = $null
  try {
    $ErrorActionPreference = 'Stop'
    $start = [System.Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $FilePath
    $start.Arguments = (($ArgumentList | ForEach-Object { ConvertTo-WindowsArgument ([string]$_) }) -join ' ')
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $start.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $start
    if (-not $process.Start()) { throw "Could not start native command: $FilePath" }
    # Read both pipes asynchronously to avoid blocking when either stream fills.
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()
    return [pscustomobject]@{ StdOut = [string]$stdout; StdErr = [string]$stderr; ExitCode = [int]$process.ExitCode }
  } finally {
    if ($process) { $process.Dispose() }
    $ErrorActionPreference = $previousPreference
  }
}

function Convert-VerificationJson {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)]$Result,
    [Parameter(Mandatory=$true)][string[]]$ExpectedKeys,
    [Parameter(Mandatory=$true)][string]$Context
  )
  if ([int]$Result.ExitCode -ne 0) {
    $detail = ([string]$Result.StdErr).Trim()
    if (-not $detail) { $detail = 'native command returned no stderr text' }
    throw "$Context failed with psql exit code $($Result.ExitCode): $detail"
  }

  $diagnostics = @(([string]$Result.StdErr -split "`r?`n") | Where-Object { $_.Trim() })
  $unexpected = @($diagnostics | Where-Object { $_ -notmatch '^\s*(NOTICE|DETAIL|HINT|CONTEXT):\s' })
  if ($unexpected.Count -gt 0) { throw "$Context returned unexpected psql stderr: $($unexpected -join ' | ')" }

  $raw = [string]$Result.StdOut
  if (-not $raw.Trim()) { throw "$Context returned empty stdout; expected one JSON object." }
  try { $parsed = ConvertFrom-Json -InputObject $raw -ErrorAction Stop }
  catch { throw "$Context returned invalid JSON stdout: $($_.Exception.Message)" }
  if ($null -eq $parsed -or $parsed -is [string] -or $parsed -is [ValueType] -or $parsed -is [System.Array]) {
    throw "$Context returned JSON that was not one object."
  }
  $actualKeys = @($parsed.PSObject.Properties | ForEach-Object { [string]$_.Name } | Sort-Object -CaseSensitive)
  $requiredKeys = @($ExpectedKeys | Sort-Object -CaseSensitive)
  if ($actualKeys.Count -ne $requiredKeys.Count) { throw "$Context returned an unexpected JSON property count." }
  for ($index=0; $index -lt $requiredKeys.Count; $index++) {
    if ($actualKeys[$index] -cne $requiredKeys[$index]) { throw "$Context returned unexpected JSON properties; expected: $($requiredKeys -join ', ')." }
  }
  return $parsed
}

function Set-CounselorPgCredential {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][ValidateSet('awfishub_dev','awfishub_t_app','postgres')][string]$Login,
    [Parameter(Mandatory=$true)][AllowEmptyString()][string]$Password,
    [Parameter(Mandatory=$true)][ValidateSet('awfishub_trainer_batch3_validation_v2')][string]$Database
  )
  $env:PGHOST = '127.0.0.1'
  $env:PGPORT = '5432'
  $env:PGSSLMODE = 'disable'
  $env:PGDATABASE = $Database
  $env:PGUSER = $Login
  $env:PGPASSWORD = $Password
}

Export-ModuleMember -Function Invoke-NativeCapture, Convert-VerificationJson, Set-CounselorPgCredential
