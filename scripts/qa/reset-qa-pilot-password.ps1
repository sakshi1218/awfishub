$ErrorActionPreference = 'Stop'

$expectedProject = 'dvhunjdjfvowkbtmmvsf'
$expectedEmail = 'qa+pilot2026qa@awfishub.test'
$confirmation = "RESET $expectedEmail $expectedProject"
$nodeScript = Join-Path $PSScriptRoot 'reset-qa-pilot-password.mjs'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if (-not (Test-Path -LiteralPath $nodeScript -PathType Leaf)) {
    throw 'The one-time reset utility is missing.'
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules\@supabase\supabase-js') -PathType Container)) {
    throw 'Dependencies are not installed. Run npm install in the repository first.'
}

$typedConfirmation = Read-Host "This will change only the password for $expectedEmail in project $expectedProject. Type exactly: $confirmation"
if ($typedConfirmation -cne $confirmation) {
    Write-Host 'Confirmation did not match. No reset was attempted.'
    exit 1
}

$secureKey = Read-Host 'Enter the authorized Supabase project secret/service-role key' -AsSecureString
$securePassword = Read-Host 'Enter the new password (minimum 12 characters)' -AsSecureString
$keyBstr = [IntPtr]::Zero
$passwordBstr = [IntPtr]::Zero
$process = $null

try {
    $keyBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    $passwordBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $keyText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyBstr)
    $passwordText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordBstr)

    if ($passwordText.Length -lt 12) {
        throw 'The new password must be at least 12 characters. No reset was attempted.'
    }

    $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = 'node'
    $startInfo.Arguments = '"' + $nodeScript + '"'
    $startInfo.WorkingDirectory = $repoRoot
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardInput = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true

    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $startInfo
    if (-not $process.Start()) { throw 'Could not start Node.js. No reset was attempted.' }

    $json = @{ secretKey = $keyText; password = $passwordText } | ConvertTo-Json -Compress
    $process.StandardInput.WriteLine($json)
    $process.StandardInput.Close()
    $keyText = $null
    $passwordText = $null
    $json = $null

    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($stdout) { Write-Output $stdout.TrimEnd() }
    if ($process.ExitCode -ne 0) {
        if ($stderr) { Write-Error $stderr.TrimEnd() }
        exit $process.ExitCode
    }
} finally {
    if ($process) { $process.Dispose() }
    if ($keyBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyBstr) }
    if ($passwordBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordBstr) }
    if ($secureKey) { $secureKey.Dispose() }
    if ($securePassword) { $securePassword.Dispose() }
    $keyText = $null
    $passwordText = $null
    $json = $null
}
