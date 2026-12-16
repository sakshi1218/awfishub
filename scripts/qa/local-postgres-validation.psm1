Set-StrictMode -Version 2.0

# Shared facade over the already exercised Counselor native-process/JSON implementation.
# Keep the source implementation centralized so all workspace validators get the same
# Windows PowerShell 5.1 argument quoting and stdout/stderr behavior.
$provenModule = Join-Path $PSScriptRoot 'counselor-verification-output.psm1'
Import-Module -Name $provenModule -Force

function Assert-LocalValidationDatabase {
  [CmdletBinding()]
  param([Parameter(Mandatory=$true)][string]$Database)
  if ($Database -cnotmatch '^(postgres|awfishub_migration_check|awfishub_[a-z0-9_]+_validation(?:_v[0-9]+)?)$') {
    throw 'Local PostgreSQL validation target must be a maintenance database or an explicitly named isolated validation database.'
  }
}

function Invoke-LocalPostgresNative {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][string]$FilePath,
    [Parameter(Mandatory=$true)][AllowEmptyCollection()][object[]]$ArgumentList
  )
  return Invoke-NativeCapture -FilePath $FilePath -ArgumentList $ArgumentList
}

function ConvertFrom-LocalPostgresJson {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)]$Result,
    [Parameter(Mandatory=$true)][string[]]$ExpectedKeys,
    [Parameter(Mandatory=$true)][string]$Context
  )
  return Convert-VerificationJson -Result $Result -ExpectedKeys $ExpectedKeys -Context $Context
}

function Set-LocalPostgresCredential {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][ValidatePattern('^(awfishub_dev|awfishub_t_[a-z0-9_]+|postgres)$')][string]$Login,
    [Parameter(Mandatory=$true)][AllowEmptyString()][string]$Password,
    [Parameter(Mandatory=$true)][string]$Database
  )
  Assert-LocalValidationDatabase -Database $Database
  $env:PGHOST = '127.0.0.1'
  $env:PGPORT = '5432'
  $env:PGSSLMODE = 'disable'
  $env:PGDATABASE = $Database
  $env:PGUSER = $Login
  # psql/libpq must receive the original raw password; URI escaping is only for Prisma URLs.
  $env:PGPASSWORD = $Password
  Remove-Item Env:PGHOSTADDR,Env:PGOPTIONS,Env:PGSERVICE,Env:PGSERVICEFILE,Env:PGTARGETSESSIONATTRS -ErrorAction SilentlyContinue
}

function New-LocalPostgresUrl {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][ValidatePattern('^(awfishub_dev|awfishub_t_[a-z0-9_]+|postgres)$')][string]$Login,
    [Parameter(Mandatory=$true)][AllowEmptyString()][string]$Password,
    [Parameter(Mandatory=$true)][string]$Database
  )
  Assert-LocalValidationDatabase -Database $Database
  $userPart = [Uri]::EscapeDataString($Login)
  $passwordPart = [Uri]::EscapeDataString($Password)
  return "postgresql://${userPart}:${passwordPart}@127.0.0.1:5432/${Database}?schema=public"
}

Export-ModuleMember -Function Invoke-LocalPostgresNative,ConvertFrom-LocalPostgresJson,Set-LocalPostgresCredential,New-LocalPostgresUrl,Assert-LocalValidationDatabase
