[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -cne $root) { throw 'Run this script from the AWfisHub repository root.' }
$baseUrl = 'http://localhost:3000'
try { $null = Invoke-WebRequest -Uri $baseUrl -Method Get -TimeoutSec 3 -UseBasicParsing }
catch { throw 'The current committed application must already be running at localhost:3000. No app or database provisioning was attempted.' }

$names = @('TRAINER_ACCEPTANCE_TRAINER_EMAIL','TRAINER_ACCEPTANCE_TRAINER_PASSWORD','TRAINER_ACCEPTANCE_FOUNDER_EMAIL','TRAINER_ACCEPTANCE_FOUNDER_PASSWORD','PLAYWRIGHT_BASE_URL')
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
$trainerCredential = $null
$founderCredential = $null
$trainerPtr = [IntPtr]::Zero
$founderPtr = [IntPtr]::Zero
$trainerPassword = $null
$founderPassword = $null
try {
  $trainerCredential = Get-Credential -Message 'Enter the existing authorized Trainer Demo account sign-in. The password field is secure.'
  if ($null -eq $trainerCredential) { throw 'Trainer credential entry was cancelled.' }
  $founderCredential = Get-Credential -Message 'Enter the existing authorized Founder account sign-in. The password field is secure.'
  if ($null -eq $founderCredential) { throw 'Founder credential entry was cancelled.' }
  $trainerPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($trainerCredential.Password)
  $founderPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($founderCredential.Password)
  $trainerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($trainerPtr)
  $founderPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($founderPtr)

  $env:TRAINER_ACCEPTANCE_TRAINER_EMAIL = $trainerCredential.UserName
  $env:TRAINER_ACCEPTANCE_TRAINER_PASSWORD = $trainerPassword
  $env:TRAINER_ACCEPTANCE_FOUNDER_EMAIL = $founderCredential.UserName
  $env:TRAINER_ACCEPTANCE_FOUNDER_PASSWORD = $founderPassword
  $env:PLAYWRIGHT_BASE_URL = $baseUrl
  $evidenceLog = Join-Path $root 'test-results/trainer-final-acceptance.log'
  New-Item -ItemType Directory -Path (Split-Path -Parent $evidenceLog) -Force | Out-Null
  Set-Content -LiteralPath $evidenceLog -Value 'Trainer and Founder authenticated browser acceptance run (sanitized output).'
  $previousPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $playwrightOutput = @(& (Join-Path $root 'node_modules/.bin/playwright.cmd') test 'tests/e2e/trainer-final-acceptance.spec.ts' --project=chromium --workers=1 --reporter=list 2>&1)
    $playwrightExitCode = $LASTEXITCODE
  } finally { $ErrorActionPreference = $previousPreference }
  foreach ($line in $playwrightOutput) {
    $safeLine = [string]$line
    foreach ($secret in @($trainerPassword,$founderPassword,$trainerCredential.UserName,$founderCredential.UserName)) {
      if (-not [string]::IsNullOrEmpty($secret)) { $safeLine = $safeLine.Replace($secret,'<redacted>') }
    }
    $safeLine = [regex]::Replace($safeLine,'(?i)(cookie\s*:\s*)[^\r\n]+','$1<redacted>')
    $safeLine = [regex]::Replace($safeLine,'(?i)(authorization\s*:\s*)[^\r\n]+','$1<redacted>')
    $safeLine = [regex]::Replace($safeLine,'(?i)(["'']?(?:set-cookie|cookies?|authorization|access[_-]?token|refresh[_-]?token|password)["'']?\s*[:=]\s*["'']?)[^"''\s,;]+','$1<redacted>')
    $safeLine = [regex]::Replace($safeLine,'(?i)\bbearer\s+[^\s,;]+','Bearer <redacted>')
    $safeLine = [regex]::Replace($safeLine,'\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\b','<redacted-jwt>')
    $safeLine = [regex]::Replace($safeLine,'(?i)(sb-[a-z0-9-]+-auth-token=)[^\s;]+','$1<redacted>')
    Write-Host $safeLine
    Add-Content -LiteralPath $evidenceLog -Value $safeLine
  }
  if ($playwrightExitCode -ne 0) { throw "Authenticated Trainer/Founder browser acceptance failed (Playwright exit $playwrightExitCode)." }
} finally {
  foreach ($name in $names) { try { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') } catch { } }
  if ($trainerPtr -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($trainerPtr) } catch { } }
  if ($founderPtr -ne [IntPtr]::Zero) { try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($founderPtr) } catch { } }
  if ($trainerCredential -and $trainerCredential.Password) { try { $trainerCredential.Password.Dispose() } catch { } }
  if ($founderCredential -and $founderCredential.Password) { try { $founderCredential.Password.Dispose() } catch { } }
  $trainerPassword = $null; $founderPassword = $null; $trainerCredential = $null; $founderCredential = $null
  $artifactRoot = Join-Path $root 'test-results/.playwright-artifacts-0'
  if (Test-Path -LiteralPath $artifactRoot) {
    $resolvedArtifactRoot = (Resolve-Path -LiteralPath $artifactRoot).Path
    $testResultsRoot = (Resolve-Path -LiteralPath (Join-Path $root 'test-results')).Path
    if (-not $resolvedArtifactRoot.StartsWith($testResultsRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Refusing to clean Playwright artifacts outside test-results.' }
    Remove-Item -LiteralPath $resolvedArtifactRoot -Recurse -Force
  }
  foreach ($artifact in Get-ChildItem (Join-Path $root 'test-results') -Directory -Filter 'trainer-final-acceptance-*' -ErrorAction SilentlyContinue) {
    $resolvedArtifact = (Resolve-Path -LiteralPath $artifact.FullName).Path
    $testResultsRoot = (Resolve-Path -LiteralPath (Join-Path $root 'test-results')).Path
    if (-not $resolvedArtifact.StartsWith($testResultsRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Refusing to clean Playwright artifacts outside test-results.' }
    Remove-Item -LiteralPath $resolvedArtifact -Recurse -Force
  }
}
