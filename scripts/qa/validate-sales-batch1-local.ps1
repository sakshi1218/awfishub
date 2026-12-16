[CmdletBinding()]
param([ValidateSet('PreflightOnly','DryRun')][string]$Mode='PreflightOnly')
$ErrorActionPreference='Stop'
$migrationName='20261225100000_sales_batch1'
$migrationPath=Join-Path $PSScriptRoot "../../prisma/migrations/$migrationName/migration.sql"
$envFile=Join-Path $PSScriptRoot '../../.env'
$tempSql=$null
$previousPg=@{PGHOST=$env:PGHOST;PGPORT=$env:PGPORT;PGUSER=$env:PGUSER;PGDATABASE=$env:PGDATABASE;PGPASSWORD=$env:PGPASSWORD;PGSSLMODE=$env:PGSSLMODE}
try {
  if(-not (Test-Path -LiteralPath $migrationPath -PathType Leaf)){throw 'Sales Batch 1 migration source is missing.'}
  if(-not (Test-Path -LiteralPath $envFile -PathType Leaf)){throw 'Local .env is required to resolve the configured migration database.'}
  $entry=Get-Content -LiteralPath $envFile | Where-Object {$_ -match '^DIRECT_URL='} | Select-Object -Last 1
  if(-not $entry -or $entry -notmatch '^DIRECT_URL="?([^"\s]+)"?$'){throw 'DIRECT_URL must be configured in the local .env file.'}
  $dbUri=[Uri]$Matches[1]
  $login=[Uri]::UnescapeDataString(($dbUri.UserInfo.Split(':')[0]))
  $passwordPart=$dbUri.UserInfo.Substring($dbUri.UserInfo.IndexOf(':')+1)
  $password=[Uri]::UnescapeDataString($passwordPart)
  $database=$dbUri.AbsolutePath.TrimStart('/')
  if($dbUri.Scheme -notin @('postgres','postgresql') -or $dbUri.Host -notin @('localhost','127.0.0.1','::1') -or ($dbUri.Port -ne 5432) -or $database -cne 'awfishub_dev' -or -not $login -or $login -ceq 'postgres') { throw 'Refusing connection: .env DIRECT_URL must name the configured local awfishub_dev database on loopback port 5432 with a non-superuser migration login.' }
  if($login -match '^(awfishub_t_app|awfishub_runtime)$'){throw 'Refusing a test runtime identity as migration owner.'}
  $psql=(Get-Command psql.exe -ErrorAction Stop).Source
  $env:PGHOST=$dbUri.Host; $env:PGPORT='5432'; $env:PGUSER=$login; $env:PGDATABASE=$database; $env:PGPASSWORD=$password; $env:PGSSLMODE='disable'
  $identitySql="SELECT current_database()||'|'||current_user||'|'||session_user||'|'||coalesce(inet_server_port()::text,'')||'|'||coalesce(inet_server_addr()::text,'')||'|'||pg_get_userbyid(d.datdba) FROM pg_catalog.pg_database d WHERE d.datname=current_database();"
  $identity=& $psql -X -q -w -A -t -v ON_ERROR_STOP=1 -c $identitySql
  if($LASTEXITCODE -ne 0){throw 'Local PostgreSQL identity query failed.'}
  $parts=([string]$identity).Trim().Split('|')
  if($parts.Count -ne 6 -or $parts[0] -cne 'awfishub_dev' -or $parts[1] -cne $login -or $parts[2] -cne $login -or $parts[3] -cne '5432' -or $parts[4] -notmatch '^(127\.|::1(/128)?$)' -or $parts[5] -cne $login){throw "Refusing database: identity guard mismatch (database='$($parts[0])', login='$($parts[1])', session='$($parts[2])', port='$($parts[3])', server='$($parts[4])', owner='$($parts[5])')."}
  $baseline=& $psql -X -q -w -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;"
  if($LASTEXITCODE -ne 0 -or ([string]$baseline).Trim() -notin @('33','44')){throw "Refusing migration dry-run: local awfishub_dev has $(([string]$baseline).Trim()) successful migrations; only exact 33- or 44-migration baselines are accepted."}
  $roles=& $psql -X -q -w -A -t -v ON_ERROR_STOP=1 -c "SELECT CASE WHEN to_regrole('awfishub_app') IS NULL THEN 'missing' ELSE 'ok' END;"
  if($LASTEXITCODE -ne 0 -or ([string]$roles).Trim() -cne 'ok'){throw 'Local hosted-compatible runtime role awfishub_app is not present.'}
  $baselineCount=([string]$baseline).Trim()
  Write-Host "PASS: local database, owner, loopback, port 5432, $baselineCount-migration baseline, and awfishub_app role guards."
  if($Mode -eq 'PreflightOnly'){return}

  $sql=Get-Content -LiteralPath $migrationPath -Raw
  if($sql -notmatch '(?m)^BEGIN;\s*$' -or $sql -notmatch '(?m)^COMMIT;\s*$'){throw 'Migration must have one explicit BEGIN/COMMIT envelope before a dry-run.'}
  $body=[regex]::Replace($sql,'(?m)^BEGIN;\s*','',1)
  $body=[regex]::Replace($body,'(?m)^COMMIT;\s*','',1)
  if($body -match '(?i)awfishub_t_app|awfishub_runtime'){throw 'Migration source contains a prohibited test-only runtime role.'}
  $guard=@'
DO $sales$ BEGIN
  IF NOT has_table_privilege('awfishub_app','public."SalesAccount"','SELECT') OR NOT has_table_privilege('awfishub_app','public."SalesAccount"','INSERT') OR NOT has_table_privilege('awfishub_app','public."SalesAccount"','UPDATE') THEN RAISE EXCEPTION 'SalesAccount runtime grants are incomplete'; END IF;
  IF NOT has_table_privilege('awfishub_app','public."SalesAccountPillar"','SELECT') OR NOT has_table_privilege('awfishub_app','public."SalesAccountPillar"','INSERT') OR NOT has_table_privilege('awfishub_app','public."SalesAccountPillar"','UPDATE') THEN RAISE EXCEPTION 'SalesAccountPillar runtime grants are incomplete'; END IF;
  IF NOT has_table_privilege('awfishub_app','public."SalesContact"','SELECT') OR NOT has_table_privilege('awfishub_app','public."SalesContact"','INSERT') OR NOT has_table_privilege('awfishub_app','public."SalesContact"','UPDATE') THEN RAISE EXCEPTION 'SalesContact runtime grants are incomplete'; END IF;
  IF NOT has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','SELECT') OR NOT has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','INSERT') OR has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','UPDATE') OR has_table_privilege('awfishub_app','public."SalesLeadStageHistory"','DELETE') THEN RAISE EXCEPTION 'SalesLeadStageHistory must be runtime append-only'; END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class WHERE relname IN ('SalesAccount','SalesAccountPillar','SalesContact','SalesLeadStageHistory') AND relrowsecurity) <> 4 THEN RAISE EXCEPTION 'Sales tables must have RLS enabled'; END IF;
END $sales$;
'@
  $tempSql=Join-Path ([System.IO.Path]::GetTempPath()) ("sales-b1-dryrun-{0}.sql" -f [Guid]::NewGuid().ToString('N'))
  $wrapped="BEGIN;`n$body`n$guard`nROLLBACK;`n"
  [System.IO.File]::WriteAllText($tempSql,$wrapped,(New-Object System.Text.UTF8Encoding($false)))
  $output=& $psql -X -q -w -v ON_ERROR_STOP=1 -f $tempSql 2>&1
  if($LASTEXITCODE -ne 0){throw 'Sales migration or runtime-grant/RLS contract failed inside the rollback-only local PostgreSQL transaction.'}
  Write-Host 'PASS: Sales Batch 1 SQL and awfishub_app grants/RLS validated in a transaction that was rolled back.'
} catch { Write-Error $_.Exception.Message; exit 1 }
finally {
  if($tempSql){$resolved=[System.IO.Path]::GetFullPath($tempSql);$tempRoot=[System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath());if($resolved.StartsWith($tempRoot,[System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolved -PathType Leaf)){Remove-Item -LiteralPath $resolved -Force -ErrorAction SilentlyContinue}}
  foreach($key in $previousPg.Keys){[Environment]::SetEnvironmentVariable($key,$previousPg[$key],'Process')}
  $password=$null;$passwordPart=$null;$dbUri=$null
}
