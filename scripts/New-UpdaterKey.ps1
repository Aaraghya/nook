# Run once on Windows, from a trusted checkout after npm ci.
$ErrorActionPreference = 'Stop'
$directory = Join-Path $HOME '.tauri'
$file = Join-Path $directory 'nook-updater.key.dpapi'
if (Test-Path -LiteralPath $file) { throw 'A Nook key already exists. Do not rotate it during a release.' }

# The CLI writes both keys to stdout. Capture it directly so no private key
# reaches the terminal, build logs, command line, or a plaintext key file.
$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node.exe).Source
$start.WorkingDirectory = (Resolve-Path "$PSScriptRoot/..").Path
$start.Arguments = 'node_modules/@tauri-apps/cli/tauri.js signer generate --ci'
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.CreateNoWindow = $true
$process = [Diagnostics.Process]::Start($start)
$output = $process.StandardOutput.ReadToEnd()
$errors = $process.StandardError.ReadToEnd()
$process.WaitForExit()
if ($process.ExitCode) { throw 'Tauri signing key generation failed.' }
$keys = [regex]::Matches(($output + [Environment]::NewLine + $errors), '(?m)^[A-Za-z0-9+/]{80,}={0,2}(?=\r?$)')
if ($keys.Count -ne 2) { throw 'Unexpected Tauri key output.' }
$public = $keys[1].Value
$decoded = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($public))
if ($decoded -notmatch '(?i)^untrusted comment: .*public key' -or
    [Convert]::FromBase64String($decoded.Split([char]10)[1]).Length -ne 42 -or
    $keys[0].Length -le $public.Length) { throw 'Invalid public key format.' }

Add-Type -AssemblyName System.Security
$bytes = [Text.Encoding]::UTF8.GetBytes($keys[0].Value)
try {
    $protected = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
    [void][IO.Directory]::CreateDirectory($directory)
    $stream = [IO.File]::Open($file, 'CreateNew', 'Write', 'None')
    try { $stream.Write($protected, 0, $protected.Length) } finally { $stream.Dispose() }
} finally {
    [Array]::Clear($bytes, 0, $bytes.Length)
    $output = $errors = $keys = $null
}
Write-Output $public
