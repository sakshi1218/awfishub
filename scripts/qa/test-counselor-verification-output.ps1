$ErrorActionPreference = 'Stop'
$modulePath = Join-Path $PSScriptRoot 'counselor-verification-output.psm1'
Import-Module -Name $modulePath -Force

function Assert-True([bool]$Condition,[string]$Message) { if(-not $Condition) { throw $Message } }
function Assert-Throws([scriptblock]$Action,[string]$Message) {
  $thrown=$false
  try { & $Action } catch { $thrown=$true }
  Assert-True $thrown $Message
}

$keys=@('database','login')
$valid=Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"awfishub_trainer_batch3_validation_v2","login":"awfishub_dev"}';StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'valid fixture'
Assert-True ($valid.database -ceq 'awfishub_trainer_batch3_validation_v2') 'valid JSON was not parsed'
Write-Host 'PASS: valid JSON.'

$notice=Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"db","login":"user"}';StdErr="NOTICE: fixture notice`nDETAIL: expected";ExitCode=0}) -ExpectedKeys $keys -Context 'notice fixture'
Assert-True ($notice.login -ceq 'user') 'PostgreSQL notice contaminated stdout parsing'
Write-Host 'PASS: PostgreSQL notice remains separate from JSON.'

$multiline=Convert-VerificationJson -Result ([pscustomobject]@{StdOut="{`n  `"database`": `"db`",`n  `"login`": `"user`"`n}";StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'multiline fixture'
Assert-True ($multiline.database -ceq 'db') 'valid multiline JSON was rejected'
Write-Host 'PASS: multiline JSON.'

Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='';StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'empty fixture' } 'empty output must fail'
Write-Host 'PASS: empty output rejected.'
Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='NOTICE: mixed into stdout';StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'invalid fixture' } 'invalid JSON must fail'
Write-Host 'PASS: invalid JSON rejected.'
Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"db","login":"user"}';StdErr='ERROR: unexpected PostgreSQL error';ExitCode=0}) -ExpectedKeys $keys -Context 'stderr error fixture' } 'PostgreSQL error text on stderr must fail even with exit code zero'
Write-Host 'PASS: unexpected PostgreSQL stderr errors fail closed.'
Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"db","login":"user"}';StdErr='psql: FATAL: denied';ExitCode=2}) -ExpectedKeys $keys -Context 'nonzero fixture' } 'nonzero native exit must fail'
Write-Host 'PASS: nonzero exit rejected.'
Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"db","login":"user"}{"second":true}';StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'multiple document fixture' } 'multiple JSON documents must fail'
Write-Host 'PASS: multiple documents rejected.'
Assert-Throws { Convert-VerificationJson -Result ([pscustomobject]@{StdOut='{"database":"db","login":"user","extra":true}';StdErr='';ExitCode=0}) -ExpectedKeys $keys -Context 'extra property fixture' } 'unexpected JSON properties must fail'
Write-Host 'PASS: unexpected properties rejected.'

$child=Join-Path $PSHOME 'powershell.exe'
$preferenceBefore=$ErrorActionPreference
$childCode='[Console]::Out.WriteLine(''{"database":"db","login":"user"}''); [Console]::Error.WriteLine(''NOTICE: child notice'')'
$captured=Invoke-NativeCapture -FilePath $child -ArgumentList @('-NoProfile','-Command',$childCode)
Assert-True ($captured.StdOut.Trim() -ceq '{"database":"db","login":"user"}') 'native stdout capture changed'
Assert-True ($captured.StdErr.Trim() -ceq 'NOTICE: child notice') 'native stderr was not captured separately'
Assert-True ($captured.ExitCode -eq 0) 'native exit code was not captured'
Assert-True ($ErrorActionPreference -ceq $preferenceBefore) 'native capture did not restore ErrorActionPreference'
Write-Host 'PASS: native stdout, stderr, and exit code captured separately.'

$failedCode='[Console]::Out.WriteLine(''partial output''); [Console]::Error.WriteLine(''ERROR: synthetic failure''); [Environment]::Exit(17)'
$failedCapture=Invoke-NativeCapture -FilePath $child -ArgumentList @('-NoProfile','-Command',$failedCode)
Assert-True ($failedCapture.StdOut.Trim() -ceq 'partial output') 'failed native stdout was not retained'
Assert-True ($failedCapture.StdErr.Trim() -ceq 'ERROR: synthetic failure') 'failed native stderr was not retained'
Assert-True ($failedCapture.ExitCode -eq 17) 'nonzero native exit code was not captured exactly'
Assert-Throws { Convert-VerificationJson -Result $failedCapture -ExpectedKeys $keys -Context 'native failure fixture' } 'nonzero native process must fail closed'
Write-Host 'PASS: nonzero native exit and diagnostics fail closed.'

$savedPg=@{}
foreach($name in @('PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE')) { $savedPg[$name]=[Environment]::GetEnvironmentVariable($name,'Process') }
try {
  Set-CounselorPgCredential -Login 'awfishub_dev' -Password 'test-owner-only' -Database 'awfishub_trainer_batch3_validation_v2'
  Assert-True ($env:PGUSER -ceq 'awfishub_dev' -and $env:PGPASSWORD -ceq 'test-owner-only') 'owner credential stage was not applied'
  Set-CounselorPgCredential -Login 'postgres' -Password 'test-backup-only' -Database 'awfishub_trainer_batch3_validation_v2'
  Assert-True ($env:PGUSER -ceq 'postgres' -and $env:PGPASSWORD -ceq 'test-backup-only') 'backup credential stage was not applied'
  Set-CounselorPgCredential -Login 'awfishub_dev' -Password 'test-owner-only' -Database 'awfishub_trainer_batch3_validation_v2'
  Assert-True ($env:PGUSER -ceq 'awfishub_dev' -and $env:PGPASSWORD -ceq 'test-owner-only') 'migration owner was not restored after backup'
  Set-CounselorPgCredential -Login 'awfishub_t_app' -Password 'test-runtime-only' -Database 'awfishub_trainer_batch3_validation_v2'
  Assert-True ($env:PGUSER -ceq 'awfishub_t_app' -and $env:PGPASSWORD -ceq 'test-runtime-only') 'restricted runtime stage was not applied'
  Assert-True ($env:PGHOST -ceq '127.0.0.1' -and $env:PGPORT -ceq '5432' -and $env:PGDATABASE -ceq 'awfishub_trainer_batch3_validation_v2' -and $env:PGSSLMODE -ceq 'disable') 'credential switch changed the approved local target'
  Write-Host 'PASS: owner, backup-only postgres, owner restore, and runtime credential switching.'
} finally {
  foreach($name in $savedPg.Keys) { [Environment]::SetEnvironmentVariable($name,$savedPg[$name],'Process') }
}
