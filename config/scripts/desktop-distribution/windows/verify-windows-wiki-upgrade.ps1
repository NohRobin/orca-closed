# Takes one user's data through the latest release, the new build, that release and the new build again,
# and checks the team wiki, its search by meaning and its page on the way.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') {
  throw 'This installs Orca and trusts a test certificate; run it only on a disposable GitHub runner.'
}
. (Join-Path $PSScriptRoot 'installed-orca.ps1')

$work = Join-Path $env:RUNNER_TEMP 'orca-wiki'
New-Item -ItemType Directory -Force $work | Out-Null
$previousTag = Save-PreviousRelease $env:GITHUB_REPOSITORY $env:RELEASE_VERSION $work
$previous = Join-Path $work 'orca-windows-setup.exe'
$env:ORCA_CHECK_TLS_HOST = 'orca-check.example.com'

function Invoke-Phase([string]$script, [string]$phase, $install) {
  node "config/scripts/desktop-distribution/windows/verify-installed-wiki-$script.mjs" $phase $work `
    (Join-Path $env:APPDATA 'orca') (Join-Path $install.Dir 'resources\bin\orca.exe') (Join-Path $install.Dir 'Orca.exe')
  if ($LASTEXITCODE -ne 0) { throw "The $phase phase of the wiki $script failed in $($install.Version)" }
}

$install = Install-Orca $previous
Write-Host "Went to $previousTag; installed apps shows $($install.Version)"
Invoke-Phase 'search' 'certificate' $install
Import-Certificate (Join-Path $work 'tls-cert.pem') -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n127.0.0.1 $env:ORCA_CHECK_TLS_HOST"
Invoke-Phase 'search' 'seed' $install

$new = (Resolve-Path 'dist\orca-windows-setup.exe').Path
$install = Install-Orca $new
if ($install.Version -ne $env:RELEASE_VERSION) { throw "Installed apps shows $($install.Version)" }
Invoke-Phase 'search' 'check' $install
Invoke-Phase 'screen' 'screen' $install
if ($env:ORCA_CHECK_DOCS_BUNDLE) { Invoke-Phase 'screen' 'bundle' $install }
else { Write-Host 'NOTE no React documents archive was given; that phase did not run' }
Invoke-Phase 'screen' 'big' $install

$install = Install-Orca $previous
Write-Host "Went back to $previousTag; installed apps shows $($install.Version)"
Invoke-Phase 'search' 'rollback' $install
Invoke-Phase 'screen' 'rollback' $install

$install = Install-Orca $new
Invoke-Phase 'screen' 'again' $install
