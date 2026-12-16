$ErrorActionPreference = 'Stop'
$runnerPath = Join-Path (Get-Location) 'scripts/qa/deploy-counselor-migrations-42-44.ps1'
$tokens = $null; $parseErrors = $null
$runnerAst = [System.Management.Automation.Language.Parser]::ParseFile($runnerPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw "Deployment runner parse failed: $(($parseErrors.Message) -join '; ')" }
$historyFunction = $runnerAst.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Assert-History' }, $true)
if (-not $historyFunction) { throw 'Assert-History was not found in the deployment runner.' }
Invoke-Expression $historyFunction.Extent.Text

$script:allowedHistoricalRollbacks = @('20261212110000_assets','20261212130000_media')
$script:sourceRows = @(Get-ChildItem -LiteralPath 'prisma/migrations' -Directory | Where-Object Name -Match '^\d{14}_.+' | Sort-Object Name | ForEach-Object {
  [pscustomobject]@{ Name = $_.Name; Hash = (Get-FileHash -LiteralPath (Join-Path $_.FullName 'migration.sql') -Algorithm SHA256).Hash.ToLowerInvariant() }
})
$script:sqlRows = ''
function SourceRows { return $script:sourceRows }
function Sql([string]$query) { return $script:sqlRows }

$script:assertions = 0
function Assert-Regression([string]$name, [bool]$condition) {
  if (-not $condition) { throw "FAIL: $name" }
  $script:assertions++
  Write-Host "PASS: $name"
}
function Set-History([int]$successfulCount, [switch]$ExtraRollback, [switch]$Unresolved, [switch]$BadChecksum) {
  $rows = @($script:sourceRows | Select-Object -First $successfulCount | ForEach-Object {
    $hash = if ($BadChecksum -and $_.Name -ceq $script:sourceRows[0].Name) { 'bad-checksum' } else { $_.Hash }
    "$($_.Name)|$hash|true|false"
  })
  $rows += @(
    '20261212110000_assets|historical-rollback|false|true',
    '20261212130000_media|historical-rollback|false|true'
  )
  if ($ExtraRollback) { $rows += '20990101000000_unexpected|historical-rollback|false|true' }
  if ($Unresolved) { $rows += '20990102000000_unresolved|unfinished|false|false' }
  $script:sqlRows = $rows -join [Environment]::NewLine
}

if ($script:sourceRows.Count -ne 44) { throw "Expected 44 local migration sources; found $($script:sourceRows.Count)." }
Set-History 41
$preDeployment = $true
try { Assert-History 41 } catch { $preDeployment = $false; Write-Host $_.Exception.Message }
Assert-Regression '41 successful migration history passes with exactly the two approved rollback records' $preDeployment

Set-History 44
$postDeployment = $true
try { Assert-History 44 } catch { $postDeployment = $false; Write-Host $_.Exception.Message }
Assert-Regression '44 successful migration history passes with exactly the two approved rollback records' $postDeployment

Set-History 41 -ExtraRollback
$unexpectedRollbackRejected = $false
try { Assert-History 41 } catch { $unexpectedRollbackRejected = $_.Exception.Message -like '*Historical rollback records differ*' }
Assert-Regression 'unexpected historical rollback is rejected' $unexpectedRollbackRejected

Set-History 41 -Unresolved
$unresolvedRejected = $false
try { Assert-History 41 } catch { $unresolvedRejected = $_.Exception.Message -like '*unresolved migration record*' }
Assert-Regression 'unresolved migration is rejected' $unresolvedRejected

Set-History 44 -BadChecksum
$checksumRejected = $false
try { Assert-History 44 } catch { $checksumRejected = $_.Exception.Message -like '*Applied migration checksum mismatch*' }
Assert-Regression 'successful migration checksum mismatch is rejected after deployment' $checksumRejected

$runnerText = Get-Content -LiteralPath $runnerPath -Raw
Assert-Regression 'PreflightOnly and Deploy share the 41-success history assertion' ($runnerText -match 'Assert-History 41;Assert-CounselorState \$false;if\(\$PreflightOnly\)' -and $runnerText -match 'Assert-History 41;Assert-CounselorState \$false')
Assert-Regression 'VerifyOnly and post-deployment share the 44-success history assertion' ($runnerText -match 'if\(\$VerifyOnly\)\{Assert-History 44' -and $runnerText -match 'Assert-Identity;Assert-History 44;Assert-CounselorState \$true')

Write-Host "PASS: $script:assertions focused Counselor migration history assertions passed; no database connection was opened."
