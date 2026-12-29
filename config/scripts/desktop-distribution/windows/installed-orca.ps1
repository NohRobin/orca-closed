# Shared by the checks that install Orca on a disposable GitHub runner.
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

function Save-PreviousRelease([string]$repo, [string]$release, [string]$folder) {
  $previousTag = gh release list --repo $repo --exclude-drafts --limit 20 --json tagName --jq '.[].tagName' |
    Where-Object { $_ -ne "v$release" } | Select-Object -First 1
  if (-not $previousTag) { throw 'No earlier release to upgrade from' }
  gh release download $previousTag --repo $repo --pattern orca-windows-setup.exe --dir $folder --clobber
  if ($LASTEXITCODE -ne 0) { throw "Could not download $previousTag" }
  # Nothing after the download needs it: not the installers, nor the apps and agents they start.
  Remove-Item Env:GH_TOKEN, Env:GITHUB_TOKEN -ErrorAction SilentlyContinue
  $previousTag
}
