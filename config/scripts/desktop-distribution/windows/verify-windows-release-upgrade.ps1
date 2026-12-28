# Takes synthetic project and plugin records from the latest release through an upgrade and rollback.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') {
  throw 'This installs Orca into the current user profile; run it only on a disposable GitHub runner.'
}

$release = $env:RELEASE_VERSION
$repo = $env:GITHUB_REPOSITORY
$work = Join-Path $env:RUNNER_TEMP 'orca-upgrade'
$appData = Join-Path $env:APPDATA 'orca'
$orcaHome = Join-Path $env:USERPROFILE '.orca'
New-Item -ItemType Directory -Force $work | Out-Null
$env:ORCA_BACKGROUND_LAUNCH = '1'

. (Join-Path $PSScriptRoot 'installed-orca.ps1')

function Invoke-HistoryPhase([string]$phase, $install) {
  node config/scripts/desktop-distribution/windows/verify-installed-release-history.mjs $phase $work $appData `
    (Join-Path $install.Dir 'resources\bin\orca.exe') (Join-Path $install.Dir 'Orca.exe')
  if ($LASTEXITCODE -ne 0) { throw "The $phase phase failed on $($install.Version)" }
}

$new = (Resolve-Path 'dist\orca-windows-setup.exe').Path
$previousTag = Save-PreviousRelease $repo $release $work
$before = Install-Orca (Join-Path $work 'orca-windows-setup.exe')
Write-Host "Installed $previousTag; installed apps shows $($before.Version)"
Invoke-HistoryPhase 'seed' $before
if (-not (Test-Path $appData)) { throw "Expected user data in $appData" }
New-Item -ItemType Directory -Force $orcaHome | Out-Null
$markers = @((Join-Path $appData 'upgrade-check.txt'), (Join-Path $orcaHome 'upgrade-check.txt'))
$markers | ForEach-Object { Set-Content $_ 'synthetic data' }

$after = Install-Orca $new
Write-Host "Installed the new build; installed apps shows $($after.Version)"
if ($after.Version -ne $release) { throw "Installed apps shows $($after.Version), expected $release" }
if ($after.Dir -ne $before.Dir) { throw "Install folder moved from $($before.Dir) to $($after.Dir)" }
$cliVersion = (& (Join-Path $after.Dir 'resources\bin\orca.exe') --version | Out-String).Trim()
if ($cliVersion -ne $release) { throw "orca --version printed $cliVersion, expected $release" }
$markers | ForEach-Object { if (-not (Test-Path $_)) { throw "Upgrade removed $_" } }

Invoke-HistoryPhase 'upgrade' $after
Invoke-HistoryPhase 'prepare-rollback' $after

$rolledBack = Install-Orca (Join-Path $work 'orca-windows-setup.exe')
if ($rolledBack.Version -ne $before.Version) { throw "Rollback installed $($rolledBack.Version), expected $($before.Version)" }
$markers | ForEach-Object { if (-not (Test-Path $_)) { throw "Rollback removed $_" } }
Invoke-HistoryPhase 'rollback' $rolledBack

$reinstalled = Install-Orca $new
if ($reinstalled.Version -ne $release) { throw "Reinstall shows $($reinstalled.Version), expected $release" }
