$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'local-postgres-validation.psm1') -Force

$names = @('PGHOST','PGPORT','PGSSLMODE','PGDATABASE','PGUSER','PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGTARGETSESSIONATTRS')
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
try {
  $raw = 'p@ss:/?#%+!'
  Set-LocalPostgresCredential -Login 'awfishub_dev' -Password $raw -Database 'awfishub_trainer_batch3_validation_v2'
  if ($env:PGHOST -cne '127.0.0.1' -or $env:PGPORT -cne '5432' -or $env:PGDATABASE -cne 'awfishub_trainer_batch3_validation_v2' -or $env:PGUSER -cne 'awfishub_dev' -or $env:PGPASSWORD -cne $raw -or $env:PGSSLMODE -cne 'disable') { throw 'Raw libpq credential assignment regression.' }
  if ($env:PGHOSTADDR -or $env:PGOPTIONS -or $env:PGSERVICE -or $env:PGSERVICEFILE -or $env:PGTARGETSESSIONATTRS) { throw 'libpq redirect/session override was not cleared.' }
  $url = [Uri](New-LocalPostgresUrl -Login 'awfishub_dev' -Password $raw -Database 'awfishub_trainer_batch3_validation_v2')
  if ($url.Host -cne '127.0.0.1' -or $url.Port -ne 5432 -or $url.AbsolutePath -cne '/awfishub_trainer_batch3_validation_v2' -or [Uri]::UnescapeDataString($url.UserInfo.Split(':',2)[1]) -cne $raw -or $url.Query -cne '?schema=public') { throw 'Prisma URL encoding/target regression.' }
  $captured = Invoke-LocalPostgresNative -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @('-NoProfile','-Command','[Console]::Out.WriteLine(''stdout-ok''); [Console]::Error.WriteLine(''NOTICE: stderr-ok'')')
  if ($captured.ExitCode -ne 0 -or $captured.StdOut.Trim() -cne 'stdout-ok' -or $captured.StdErr.Trim() -cne 'NOTICE: stderr-ok') { throw 'Proven native process capture regression.' }
  $parsed = ConvertFrom-LocalPostgresJson -Result ([pscustomobject]@{StdOut='{"db":"local","ok":true}';StdErr='NOTICE: harmless';ExitCode=0}) -ExpectedKeys @('db','ok') -Context 'shared helper regression'
  if ($parsed.db -cne 'local' -or -not $parsed.ok) { throw 'Proven JSON validation regression.' }
  $rejected = $false
  try { Set-LocalPostgresCredential -Login 'awfishub_dev' -Password $raw -Database 'awfishub_dev' } catch { $rejected = $true }
  if (-not $rejected) { throw 'Non-validation database target was not rejected.' }
  Write-Host 'PASS: shared local PostgreSQL credential, URI encoding, native capture, JSON validation and target guards.'
} finally {
  foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
}
