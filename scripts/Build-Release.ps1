#Requires -Version 7.0
# Build with no signing secrets in the environment. Only the updater bundle
# step receives the signing key. No git push, tag, or release is created.
param(
    [ValidateSet('All', 'Build', 'Bundle')]
    [string]$Stage = 'All',
    [ValidateSet('x86_64-pc-windows-msvc', 'x86_64-pc-windows-gnu')]
    [string]$Target = 'x86_64-pc-windows-msvc',
    [switch]$Review
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Set-Location "$PSScriptRoot/.."
$version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or (Get-Content package.json -Raw | ConvertFrom-Json).version -ne $version) {
    throw 'Expected matching stable versions in package.json and tauri.conf.json.'
}
$targetRoot = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'src-tauri/target' }
$release = Join-Path $targetRoot "$Target/release"
$assets = if ($Review) { "src-tauri/target/review/v$version" } else { "src-tauri/target/v$version" }
$cli = 'node_modules/@tauri-apps/cli/tauri.js'

function Invoke-NookTauri {
    & node $cli @args
    if ($LASTEXITCODE) { throw 'Tauri build or bundle failed.' }
}

if ($Stage -ne 'Bundle') {
    if ($env:TAURI_SIGNING_PRIVATE_KEY -or $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
        throw 'Keep signing secrets out of the build. Supply them only in a separate -Stage Bundle step.'
    }
    Invoke-NookTauri build --ci --target $Target --no-bundle '--' --locked
    if ($Stage -eq 'Build') { return }
}

$app = Get-Item -LiteralPath "$release/nook.exe"
if ($app.VersionInfo.ProductVersion -ne $version) { throw 'Build version mismatch.' }
if (Test-Path -LiteralPath $assets) { throw "Move the previous draft out of $assets before packaging." }
[void](New-Item -ItemType Directory -Path $assets)
$base = "Nook_${version}_x64"
$setup = "$base-setup.exe"
$msi = "${base}_en-US.msi"

# A portable binary has no installer marker. Snapshot it before the bundler
# patches the executable with the MSI / NSIS identifier for each installer.
$portable = @($app.FullName)
if ($Target.EndsWith('-gnu')) {
    $portable += (Get-Item -LiteralPath "$release/WebView2Loader.dll").FullName
}
Compress-Archive -LiteralPath $portable -DestinationPath "$assets/$base-portable.zip"
try {
    if (!$env:TAURI_SIGNING_PRIVATE_KEY) {
        if ($env:CI) { throw 'Missing TAURI_SIGNING_PRIVATE_KEY in the signing environment.' }
        Add-Type -AssemblyName System.Security
        $keyPath = Join-Path $HOME '.tauri/nook-updater.key.dpapi'
        $keyBytes = [Security.Cryptography.ProtectedData]::Unprotect(
            [IO.File]::ReadAllBytes($keyPath), $null, 'CurrentUser')
        try { $env:TAURI_SIGNING_PRIVATE_KEY = [Text.Encoding]::UTF8.GetString($keyBytes) }
        finally { [Array]::Clear($keyBytes, 0, $keyBytes.Length) }
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
    }
    Invoke-NookTauri bundle --ci --target $Target --bundles 'msi,nsis' --config src-tauri/tauri.updater.conf.json
} finally {
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
foreach ($path in @("msi/$msi","nsis/$setup")) {
    Copy-Item -LiteralPath "$release/bundle/$path", "$release/bundle/$path.sig" -Destination $assets
}
Invoke-NookTauri bundle --ci --target $Target --bundles nsis --config src-tauri/tauri.offline.conf.json
$offline = Get-Item -LiteralPath "$release/bundle/nsis/$setup"
if ($offline.Length -lt 100MB -or $offline.VersionInfo.ProductVersion -ne $version) {
    throw 'Offline WebView2 installer missing or incorrect version.'
}
Copy-Item -LiteralPath $offline.FullName -Destination "$assets/nook.exe"
# Both NSIS builds use the same filename. Keep the small installer beside
# its matching detached signature in the intermediate bundle directory too.
Copy-Item -LiteralPath "$assets/$setup" -Destination $offline.FullName
& node scripts/updater-manifest.mjs $assets
if ($LASTEXITCODE) { throw 'Updater metadata generation failed.' }
$oldPath = $env:PATH
try {
    $env:PATH = "$((Resolve-Path $release).Path);$oldPath"
    & cargo run --manifest-path src-tauri/Cargo.toml --locked --release --target $Target --example verify_update -- (Resolve-Path $assets).Path
    if ($LASTEXITCODE) { throw 'Update verification failed. Do not upload this draft.' }
} finally { $env:PATH = $oldPath }
Get-ChildItem -LiteralPath $assets -File | Get-FileHash -Algorithm SHA256 | Format-Table Hash,Path
