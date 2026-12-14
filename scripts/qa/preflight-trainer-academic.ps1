[CmdletBinding()]
param()

# Local source-only preflight. This script does not read connection strings or contact a database.
$ErrorActionPreference = 'Stop'
$expected = @(
  [pscustomobject]@{ Name = '20261221100000_academic_rbac_contract'; Checksum = '8cf2a3c2a05ee3138a84e895f77f7c1b756e5d3069c78453547df9c0bd95568f' },
  [pscustomobject]@{ Name = '20261221110000_academic_foundation'; Checksum = 'e5aac56c905849ec2b692f12080497af41adc8594df71b784419ebb7d73b9303' },
  [pscustomobject]@{ Name = '20261221120000_academic_sessions_attendance'; Checksum = '03fc0af8d3a4922a5b2b4b0a8104733eb39e757d472864f361171746d20dc4b6' },
  [pscustomobject]@{ Name = '20261221130000_academic_session_integrity'; Checksum = 'ab9be4a597f8930b7007f1fb6f012b746bc2a2d3525556f85257d78a9f00a5e6' }
)

$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'prisma/schema.prisma') -PathType Leaf)) {
  throw 'Run this source-only preflight from the AWfisHub repository root.'
}

$directories = @(Get-ChildItem -LiteralPath (Join-Path $root 'prisma/migrations') -Directory | ForEach-Object Name | Sort-Object)
if ($directories.Count -ne 40) { throw "Expected 40 migration directories (36 existing plus 4 academic); found $($directories.Count)." }
foreach ($migration in $expected) {
  if ($migration.Name -notin $directories) { throw "Academic migration directory is missing: $($migration.Name)." }
  $source = Join-Path $root "prisma/migrations/$($migration.Name)/migration.sql"
  if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Migration SQL is missing: $($migration.Name)." }
  $actual = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -cne $migration.Checksum) { throw "Pinned migration checksum differs: $($migration.Name)." }
}

Write-Host 'PASS: 40 migration directories are present and all four Trainer academic migration checksums match.'
Write-Host 'No database connection was opened and no migration was applied.'
