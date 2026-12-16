$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runner = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'deploy-sales-migrations-45-47.ps1')).Path
$operatorRunnerPath = 'C:\Users\karti\Documents\ChatGPT\awfishub\awfishub\scripts\qa\deploy-sales-migrations-45-47.ps1'
if ([IO.Path]::GetFullPath($runner) -cne [IO.Path]::GetFullPath($operatorRunnerPath)) { throw "Regression test is not targeting the operator runner: $runner." }
$module = Join-Path $PSScriptRoot 'counselor-migration-reconciliation.psm1'
$tokens = $null; $parseErrors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($runner,[ref]$tokens,[ref]$parseErrors)
if ($parseErrors) { throw ('Sales hosted runner PowerShell parse failed: ' + ($parseErrors -join '; ')) }

$pins = @(
  [pscustomobject]@{Name='20261225100000_sales_batch1'; Hash='dffe170b1bd0a7e5a22b9ba4a3e3ff7bd4b5404b5728e148eeb0d9553caa1b43'},
  [pscustomobject]@{Name='20261226100000_sales_batch2_commercial'; Hash='572de5ac7dce1f1fb815d8716c1448e19ee395ce64d064d993b8d663c4e19937'},
  [pscustomobject]@{Name='20261227100000_sales_batch3_targets_analytics'; Hash='3f961b38b758b31bf35a37b2f18c51a01029f964acdf5a8ce17f08a21a4132f6'}
)
$dirs = @(Get-ChildItem -LiteralPath (Join-Path $root 'prisma/migrations') -Directory | Where-Object Name -Match '^\d{14}_.+' | Sort-Object Name)
if ($dirs.Count -ne 47) { throw "Expected 47 migrations; found $($dirs.Count)." }
for ($i=0; $i -lt 3; $i++) {
  $path = Join-Path $dirs[44 + $i].FullName 'migration.sql'
  $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($dirs[44 + $i].Name -cne $pins[$i].Name -or $hash -cne $pins[$i].Hash) { throw "Pinned mismatch: name=$($dirs[44+$i].Name) expected=$($pins[$i].Name); hash=$hash expectedhash=$($pins[$i].Hash)" }
  $sql = [IO.File]::ReadAllText($path)
  if ($sql -match '(?i)awfishub_t_app|awfishub_runtime') { throw "Environment-specific runtime login in $($pins[$i].Name)." }
  if ([regex]::Matches($sql,'(?m)^BEGIN;\s*$').Count -ne 1 -or [regex]::Matches($sql,'(?m)^COMMIT;\s*$').Count -ne 1) { throw "Invalid transaction envelope in $($pins[$i].Name)." }
}

$runnerText = [IO.File]::ReadAllText($runner)
if ($runnerText.Contains('Historical rollback source checksum mismatch')) { throw 'Obsolete rollback-to-current-source checksum comparison remains in the operator runner.' }
foreach ($required in @('Assert-CounselorMigrationHistory','Save-CounselorManifestAtomic','pg_dump.exe','pg_restore.exe','migrate deploy','ROLLBACK;','awfishub_runtime','"DeploymentEnvironment"','PreflightOnly')) {
  if (-not $runnerText.Contains($required)) { throw "Runner infrastructure/assertion missing: $required." }
}
foreach ($checksum in @('246ea5358c64fb90112868fe7c9cea0f6119d69f0448c9d4f19c4f5b1a2bd6ec','0acbdbaba340d0b42620c542f35e7b938ef29dcefb4eb18d83bdff4698728db7')) { if (-not $runnerText.Contains($checksum)) { throw "Approved historical checksum missing from runner: $checksum." } }
if ($runnerText -match 'migrate resolve') { throw 'Sales runner unexpectedly performs migration reconciliation.' }
if ($runnerText -notmatch 'if \(\$SuccessfulCount -eq 44\) \{ return Invoke-SalesJson \$catalogQuery \}') { throw 'Migration 44 verification must avoid querying tables introduced by Sales migrations.' }

Import-Module $module -Force
$newBatch1Tables = @('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory')
$newBatch2Tables = @('SalesFollowupEvent','SalesProposal','SalesQuoteVersion','SalesQuoteLineItem','SalesDealClosure','SalesHandoverPackage')
$newBatch3Tables = @('SalesCommercialTarget')
$salesTables = @($newBatch1Tables + $newBatch2Tables + $newBatch3Tables)
function Invoke-SalesJson([string]$Query) { return $Query }
$runnerAst = [System.Management.Automation.Language.Parser]::ParseFile($runner,[ref]$null,[ref]$null)
$schemaFunction = $runnerAst.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Get-SalesSchemaState' },$true)
if (-not $schemaFunction) { throw 'Prefix-aware Sales schema verifier was not found.' }
. ([scriptblock]::Create($schemaFunction.Extent.Text))
$query44 = Get-SalesSchemaState 44
$query45 = Get-SalesSchemaState 45
$query46 = Get-SalesSchemaState 46
$query47 = Get-SalesSchemaState 47
if ($query44 -match 'SalesAccount|SalesFollowupEvent|SalesCommercialTarget|SalesLeadStageHistory') { throw 'Migration 44 schema verification references tables not yet created.' }
if ($query45 -match 'SalesQuoteVersion|SalesCommercialTarget' -or $query46 -match 'SalesCommercialTarget') { throw 'Prefix schema verification references tables from a later batch.' }
if ($query47 -notmatch 'SalesCommercialTarget' -or $query47 -notmatch 'SalesQuoteVersion_immutable') { throw 'Final schema verification omits Batch 2/3 assertions.' }

$approvedHistoricalRollbackChecksums = @{
  '20261212110000_assets'='246ea5358c64fb90112868fe7c9cea0f6119d69f0448c9d4f19c4f5b1a2bd6ec'
  '20261212130000_media'='0acbdbaba340d0b42620c542f35e7b938ef29dcefb4eb18d83bdff4698728db7'
}
$allowed = @('20261212110000_assets','20261212130000_media')
$allowedHistoricalRollbacks = $allowed
$manifest = [ordered]@{Version=1;ProjectRef='dvhunjdjfvowkbtmmvsf';ExpectedBaselineSuccessfulMigrations=44;ExpectedSuccessfulMigrations=47;AllowedHistoricalRollbacks=@($allowed);HistoricalRollbackChecksums=[ordered]@{ '20261212110000_assets'=$approvedHistoricalRollbackChecksums['20261212110000_assets']; '20261212130000_media'=$approvedHistoricalRollbackChecksums['20261212130000_media'] };Migrations=@($pins | ForEach-Object {[ordered]@{Name=$_.Name;OriginalSha256=$_.Hash}})}
Set-CounselorManifestProperty -Manifest $manifest -Name 'ManifestSha256' -Value (Get-CounselorManifestDigest $manifest)
$serialized = $manifest | ConvertTo-Json -Depth 10 | ConvertFrom-Json
if ((Get-CounselorManifestDigest $serialized) -cne $serialized.ManifestSha256) { throw 'PowerShell 5.1 manifest digest did not survive JSON round trip.' }

$sourceRows = @($dirs | ForEach-Object { [pscustomobject]@{Name=$_.Name;Hash=(Get-FileHash (Join-Path $_.FullName 'migration.sql') -Algorithm SHA256).Hash.ToLowerInvariant()} })
$history = @()
foreach ($source in ($sourceRows | Select-Object -First 44)) { $history += [pscustomobject]@{Name=$source.Name;Checksum=$source.Hash;Finished=$true;RolledBack=$false;Malformed=$false} }
$history += @([pscustomobject]@{Name='20261212110000_assets';Checksum=$approvedHistoricalRollbackChecksums['20261212110000_assets'];Finished=$false;RolledBack=$true;Malformed=$false},[pscustomobject]@{Name='20261212130000_media';Checksum=$approvedHistoricalRollbackChecksums['20261212130000_media'];Finished=$false;RolledBack=$true;Malformed=$false})
$rollbackSourceNames = @('20261212110000_assets','20261212130000_media')
foreach ($rollbackName in $rollbackSourceNames) {
  $currentSource = @($sourceRows | Where-Object Name -CEQ $rollbackName)
  if ($currentSource.Count -ne 1 -or $currentSource[0].Hash -ceq $approvedHistoricalRollbackChecksums[$rollbackName]) { throw "Regression fixture no longer distinguishes historical rollback from current source checksum: $rollbackName." }
}
$rollbackCheck = $runnerAst.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-SalesHistoricalRollbacks' },$true)
if (-not $rollbackCheck) { throw 'Approved historical checksum validator was not found.' }
. ([scriptblock]::Create($rollbackCheck.Extent.Text))
$script:SalesHistoryFixture = $history
function Read-SalesHistory { return @($script:SalesHistoryFixture) }
function Get-SourceRows { return $sourceRows }
$historyFunction = $runnerAst.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-SalesHistory' },$true)
if (-not $historyFunction) { throw 'Production Sales history wrapper was not found.' }
. ([scriptblock]::Create($historyFunction.Extent.Text))
$null = Assert-SalesHistory 44
$badRollback = @($history); $badRollback[-1] = $badRollback[-1].psobject.Copy(); $badRollback[-1].Checksum = 'f'*64
try { $script:SalesHistoryFixture=$badRollback; Assert-SalesHistory 44; throw 'Incorrect historical rollback checksum was accepted.' } catch { if ($_.Exception.Message -eq 'Incorrect historical rollback checksum was accepted.') { throw } }
$badRollback = @($history) + [pscustomobject]@{Name='unexpected_rollback';Checksum='a'*64;Finished=$false;RolledBack=$true;Malformed=$false}
try { $script:SalesHistoryFixture=$badRollback; Assert-SalesHistory 44; throw 'Unexpected historical rollback was accepted.' } catch { if ($_.Exception.Message -eq 'Unexpected historical rollback was accepted.') { throw } }
$badHistory = @($history); $badHistory[0] = $badHistory[0].psobject.Copy(); $badHistory[0].Checksum = 'f'*64
try { $script:SalesHistoryFixture=$badHistory; Assert-SalesHistory 44; throw 'Successful source checksum mismatch was accepted.' } catch { if ($_.Exception.Message -eq 'Successful source checksum mismatch was accepted.') { throw } }
$badHistory = @($history) + [pscustomobject]@{Name='unfinished';Checksum='a'*64;Finished=$false;RolledBack=$false;Malformed=$false}
try { $script:SalesHistoryFixture=$badHistory; Assert-SalesHistory 44; throw 'Unresolved migration was accepted.' } catch { if ($_.Exception.Message -eq 'Unresolved migration was accepted.') { throw } }
$futureHistory = @($history)
foreach ($source in ($sourceRows | Select-Object -First 47)) { if (-not (@($futureHistory | Where-Object Name -CEQ $source.Name).Count)) { $futureHistory += [pscustomobject]@{Name=$source.Name;Checksum=$source.Hash;Finished=$true;RolledBack=$false;Malformed=$false} } }
$script:SalesHistoryFixture = $futureHistory
$null = Assert-SalesHistory 47

$bodies = @()
foreach ($directory in ($dirs | Select-Object -Last 3)) {
  $lines = [IO.File]::ReadAllLines((Join-Path $directory.FullName 'migration.sql'))
  if ($lines[0].Trim() -cne 'BEGIN;' -or $lines[-1].Trim() -cne 'COMMIT;') { throw "Transaction boundaries changed: $($directory.Name)." }
  $bodies += [string]::Join([Environment]::NewLine,@($lines | Select-Object -Skip 1 -First ($lines.Count - 2)))
}
$combined = 'BEGIN;' + [Environment]::NewLine + ($bodies -join [Environment]::NewLine) + [Environment]::NewLine + 'ROLLBACK;' + [Environment]::NewLine
if ([regex]::Matches($combined,'(?m)^BEGIN;\s*$').Count -ne 1 -or [regex]::Matches($combined,'(?m)^ROLLBACK;\s*$').Count -ne 1 -or $combined -match '(?m)^COMMIT;\s*$') { throw 'Combined validation must be one rollback-only transaction.' }
Write-Host "PASS: production runner history wrapper exercised from $runner with actual hosted 44-success/2-rollback fixture; approved historical checksums, successful-source mismatch, unexpected rollback, unresolved row and 47-success state validated."

