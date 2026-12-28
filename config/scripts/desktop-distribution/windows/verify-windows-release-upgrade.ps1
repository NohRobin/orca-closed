# Installs the latest published release, creates synthetic data, then installs the new build over it.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') {
  throw 'This installs Orca into the current user profile; run it only on a disposable GitHub runner.'
}

$release = $env:RELEASE_VERSION
$repo = $env:GITHUB_REPOSITORY
$work = Join-Path $env:RUNNER_TEMP 'orca-upgrade'
$appData = Join-Path $env:APPDATA 'orca'
$orcaHome = Join-Path $env:USERPROFILE '.orca'
$project = Join-Path $work 'sample-project'
New-Item -ItemType Directory -Force $work, $project | Out-Null
$env:ORCA_BACKGROUND_LAUNCH = '1'

function Get-InstalledOrca {
  $entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
      Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'Orca' })
  if ($entries.Count -ne 1) { throw "Expected one installed Orca entry, found $($entries.Count)" }
  $uninstaller = [regex]::Match($entries[0].UninstallString, '^"([^"]+)"').Groups[1].Value
  [pscustomobject]@{ Version = $entries[0].DisplayVersion; Dir = Split-Path $uninstaller }
}

function Install-Orca([string]$installer) {
  $process = Start-Process $installer -ArgumentList '/S' -PassThru
  if (-not $process.WaitForExit(300000)) { throw "$installer did not finish in 5 minutes" }
  if ($process.ExitCode -ne 0) { throw "$installer exited with $($process.ExitCode)" }
  Get-InstalledOrca
}

function Start-Orca($install) {
  Start-Process (Join-Path $install.Dir 'Orca.exe') | Out-Null
  $cli = Join-Path $install.Dir 'resources\bin\orca.exe'
  foreach ($attempt in 1..60) {
    $status = & $cli status --json 2>$null | Out-String
    if ($LASTEXITCODE -eq 0 -and $status -match '"reachable":\s*true') { return $cli }
    Start-Sleep 2
  }
  throw "Orca did not become ready: $status"
}

function Stop-Orca {
  taskkill /IM Orca.exe 2>&1 | Out-Null
  Start-Sleep 5
  taskkill /F /IM Orca.exe 2>&1 | Out-Null
  Start-Sleep 2
  $global:LASTEXITCODE = 0
}

$previousTag = gh release list --repo $repo --exclude-drafts --limit 20 --json tagName --jq '.[].tagName' |
  Where-Object { $_ -ne "v$release" } | Select-Object -First 1
if (-not $previousTag) { throw 'No earlier release to upgrade from' }
gh release download $previousTag --repo $repo --pattern orca-windows-setup.exe --dir $work --clobber
if ($LASTEXITCODE -ne 0) { throw "Could not download $previousTag" }

$before = Install-Orca (Join-Path $work 'orca-windows-setup.exe')
Write-Host "Installed $previousTag; installed apps shows $($before.Version)"
$cli = Start-Orca $before
& $cli repo add --path $project --kind folder --json | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not add the synthetic project' }
Start-Sleep 5
Stop-Orca
if (-not (Test-Path $appData)) { throw "Expected user data in $appData" }
New-Item -ItemType Directory -Force $orcaHome | Out-Null
$markers = @((Join-Path $appData 'upgrade-check.txt'), (Join-Path $orcaHome 'upgrade-check.txt'))
$markers | ForEach-Object { Set-Content $_ 'synthetic data' }

$after = Install-Orca (Resolve-Path 'dist\orca-windows-setup.exe').Path
Write-Host "Installed the new build; installed apps shows $($after.Version)"
if ($after.Version -ne $release) { throw "Installed apps shows $($after.Version), expected $release" }
if ($after.Dir -ne $before.Dir) { throw "Install folder moved from $($before.Dir) to $($after.Dir)" }
$cliVersion = (& (Join-Path $after.Dir 'resources\bin\orca.exe') --version | Out-String).Trim()
if ($cliVersion -ne $release) { throw "orca --version printed $cliVersion, expected $release" }
$markers | ForEach-Object { if (-not (Test-Path $_)) { throw "Upgrade removed $_" } }

$cli = Start-Orca $after
$repos = & $cli repo list --json | Out-String
Stop-Orca
if ($repos -notmatch 'sample-project') { throw "The project added before the upgrade is missing: $repos" }
Write-Host "Upgrade from $previousTag to v$release kept user data in $appData and $orcaHome"
