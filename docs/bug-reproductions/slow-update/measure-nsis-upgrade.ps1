[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PreviousInstaller,
    [Parameter(Mandatory)][string]$NewInstaller,
    [ValidateRange(3, 5)][int]$Repeats = 3
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Run on a fresh GitHub-hosted Windows runner.'
}
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
function Get-OrcaInstall {
    Get-ItemProperty -Path $registry -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Orca' }
}

$roamingProfile = Join-Path $env:APPDATA 'orca'
if (@(Get-OrcaInstall).Count -ne 0 -or (Test-Path -LiteralPath $roamingProfile)) {
    throw 'The test requires an unused runner profile.'
}
$PreviousInstaller = (Resolve-Path -LiteralPath $PreviousInstaller).ProviderPath
$NewInstaller = (Resolve-Path -LiteralPath $NewInstaller).ProviderPath
if ($PreviousInstaller -eq $NewInstaller) { throw 'Supply two distinct NSIS installers.' }
$env:ORCA_BACKGROUND_LAUNCH = '1'
Remove-Item Env:GH_TOKEN, Env:GITHUB_TOKEN -ErrorAction SilentlyContinue

$work = Join-Path $env:RUNNER_TEMP ('orca-nsis-' + [Guid]::NewGuid().ToString('N'))
$seededProfile = Join-Path $roamingProfile 'benchmark-fixture'
$installLock = Join-Path $env:LOCALAPPDATA 'Orca\install.lock'
$maxInstallMs = 120000
$maxTrialMs = 45 * 60 * 1000
$suite = [Diagnostics.Stopwatch]::StartNew()
[IO.Directory]::CreateDirectory($work) | Out-Null

function Install-Previous {
    $proc = Start-Process -FilePath $PreviousInstaller -ArgumentList '/S' -PassThru
    try {
        if (-not $proc.WaitForExit($maxInstallMs) -or $proc.ExitCode -ne 0) {
            throw 'Installing the baseline version failed or timed out.'
        }
    } finally {
        $proc.Dispose()
    }
    $entry = @(Get-OrcaInstall)
    if ($entry.Count -ne 1 -or $entry[0].DisplayVersion -ne '1.4.214-closed.12') {
        throw 'The installed baseline must be closed.12.'
    }
    $uninstallerPath = [regex]::Match($entry[0].UninstallString, '^"([^"]+)"').Groups[1].Value
    if (-not $uninstallerPath) { throw 'The NSIS registration is missing its uninstall path.' }
    $installDir = Split-Path -Parent $uninstallerPath
    $exe = Join-Path $installDir 'Orca.exe'
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Installed Orca was not found.' }
    $installDir
}

function Add-SyntheticFiles([string]$Root, [int]$Files, [byte[]]$Payload) {
    for ($i = 0; $i -lt $Files; $i++) {
        $bucket = Join-Path $Root ([string][int][Math]::Floor($i / 100))
        if ($i % 100 -eq 0) { [IO.Directory]::CreateDirectory($bucket) | Out-Null }
        [IO.File]::WriteAllBytes((Join-Path $bucket "$i.bin"), $Payload)
    }
}

function Test-RealtimeProtection {
    try { (Get-MpComputerStatus -ErrorAction Stop).RealTimeProtectionEnabled -eq $true } catch { $null }
}

function Get-UninstallerIds {
    $matches = Get-Process -Name 'old-uninstaller', 'Uninstall Orca' -ErrorAction SilentlyContinue
    foreach ($process in $matches) {
        try { $process.Id } finally { $process.Dispose() }
    }
}

function Measure-Nsis([string]$Case, [int]$Trial, [string]$Root) {
    $exe = Join-Path $Root 'Orca.exe'
    $asar = Join-Path $Root 'resources\app.asar'
    $oldPayload = (Get-Item -LiteralPath $asar).LastWriteTimeUtc
    $stopwatch = [Diagnostics.Stopwatch]::StartNew()
    $setup = Start-Process -FilePath $NewInstaller -ArgumentList '/S' -PassThru
    $lockStart = $null
    $lockEnd = $null
    $oldStart = $null
    $oldLast = $null
    $payloadChanged = $null
    $exeMissing = $null
    $oldIds = [Collections.Generic.HashSet[int]]::new()
    try {
        while (-not $setup.HasExited -and $stopwatch.ElapsedMilliseconds -lt $maxInstallMs) {
            $ms = $stopwatch.ElapsedMilliseconds
            $locked = [IO.File]::Exists($installLock)
            if ($locked -and $null -eq $lockStart) { $lockStart = $ms }
            if (-not $locked -and $null -ne $lockStart -and $null -eq $lockEnd) { $lockEnd = $ms }
            foreach ($oldId in @(Get-UninstallerIds)) {
                $null = $oldIds.Add($oldId)
                if ($null -eq $oldStart) { $oldStart = $ms }
                $oldLast = $ms
            }
            if ($null -eq $exeMissing -and -not [IO.File]::Exists($exe)) { $exeMissing = $ms }
            if ($null -eq $payloadChanged -and [IO.File]::Exists($asar) -and
                [IO.File]::GetLastWriteTimeUtc($asar) -ne $oldPayload) {
                $payloadChanged = $ms
            }
            Start-Sleep -Milliseconds 100
        }
        if (-not $setup.HasExited) { throw 'Upgrade timed out.' }
        $elapsed = $stopwatch.ElapsedMilliseconds
        [ordered]@{
            case = $Case
            trial = $Trial
            totalMs = $elapsed
            exitCode = $setup.ExitCode
            realtimeProtection = Test-RealtimeProtection
            installLockFirstMs = $lockStart
            oldUninstallerFirstMs = $oldStart
            oldUninstallerLastMs = $oldLast
            oldUninstallerProcesses = $oldIds.Count
            oldExecutableFirstMissingMs = $exeMissing
            newPayloadFirstChangeMs = $payloadChanged
            installLockReleasedMs = $lockEnd
        } | ConvertTo-Json -Compress
        if ($setup.ExitCode -ne 0 -or @(Get-OrcaInstall | Where-Object {
            $_.DisplayVersion -eq '1.4.214-closed.13'
        }).Count -ne 1) {
            throw 'Upgrade failed or the reported target was not closed.13.'
        }
    } finally {
        $setup.Dispose()
    }
}

function Stop-OwnedProcess([Diagnostics.Process]$Process) {
    try {
        if (-not $Process.HasExited) {
            $Process.Kill()
            if (-not $Process.WaitForExit(5000)) { throw 'A process started by this trial survived cleanup.' }
        }
    } finally {
        $Process.Dispose()
    }
}

$rng = [Random]::new(21413)
$cases = @('baseline', 'profile-large', 'install-files-large', 'orca-open', 'bundled-children', 'defender-off')
$originalDefenderPreference = $null
$realtimeBaseline = Test-RealtimeProtection
if ($realtimeBaseline -eq $true) {
    try { $originalDefenderPreference = (Get-MpPreference).DisableRealtimeMonitoring } catch {}
}

[byte[]]$small = New-Object byte[] 1024
[byte[]]$large = New-Object byte[] (1024 * 1024)
[Random]::new(214).NextBytes($small)
[Random]::new(13).NextBytes($large)
$nodePath = (Get-Command node -CommandType Application).Source
try {
    for ($trial = 1; $trial -le $Repeats; $trial++) {
        foreach ($scenario in ($cases | Sort-Object { $rng.Next() })) {
            if ($suite.ElapsedMilliseconds -ge $maxTrialMs) { throw 'Suite reached its time budget.' }
            if ($scenario -eq 'defender-off' -and $null -eq $originalDefenderPreference) {
                @{ case = $scenario; trial = $trial; skipped = 'realtime-baseline-unavailable' } | ConvertTo-Json -Compress
                continue
            }
            $root = Install-Previous
            $children = [Collections.Generic.List[Diagnostics.Process]]::new()
            $changedDefender = $false
            try {
                [IO.Directory]::CreateDirectory($seededProfile) | Out-Null
                [IO.File]::WriteAllText((Join-Path $seededProfile 'sentinel'), 'synthetic')
                $worker = Join-Path $root 'benchmark-worker.exe'
                Copy-Item -LiteralPath $nodePath -Destination $worker
                switch ($scenario) {
                    'profile-large' {
                        Add-SyntheticFiles (Join-Path $seededProfile 'history') 20000 $small
                        Add-SyntheticFiles (Join-Path $seededProfile 'attachments') 128 $large
                    }
                    'install-files-large' { Add-SyntheticFiles (Join-Path $root 'benchmark-files') 20000 $small }
                    'orca-open' {
                        $data = Join-Path $work "data-$trial"
                        $benchHome = Join-Path $work "home-$trial"
                        [IO.Directory]::CreateDirectory($benchHome) | Out-Null
                        $previousProfile = $env:USERPROFILE
                        try {
                            $env:ORCA_E2E_USER_DATA_DIR = $data
                            $env:ORCA_E2E_HOME_DIR = $benchHome
                            $env:ORCA_E2E_HEADLESS = '1'
                            $env:USERPROFILE = $benchHome
                            $app = Start-Process -FilePath (Join-Path $root 'Orca.exe') -PassThru
                            $children.Add($app)
                        } finally {
                            $env:USERPROFILE = $previousProfile
                            Remove-Item Env:ORCA_E2E_USER_DATA_DIR, Env:ORCA_E2E_HOME_DIR, Env:ORCA_E2E_HEADLESS
                        }
                        Start-Sleep -Seconds 3
                        if ($app.HasExited) { throw 'The test Orca process quit before the upgrade.' }
                    }
                    'bundled-children' {
                        for ($i = 0; $i -lt 24; $i++) {
                            $children.Add((Start-Process -FilePath $worker -ArgumentList '-e "setInterval(()=>{},1e6)"' -WindowStyle Hidden -PassThru))
                        }
                        if (@($children | Where-Object { -not $_.HasExited }).Count -ne 24) {
                            throw 'A synthetic in-install child process did not stay running.'
                        }
                    }
                    'defender-off' {
                        $changedDefender = $true
                        try { Set-MpPreference -DisableRealtimeMonitoring $true -ErrorAction Stop } catch {}
                        if ((Test-RealtimeProtection) -ne $false) {
                            @{ case = $scenario; trial = $trial; skipped = 'realtime-toggle-unavailable' } | ConvertTo-Json -Compress
                            continue
                        }
                    }
                }
                Measure-Nsis $scenario $trial $root
                if (-not (Test-Path -LiteralPath (Join-Path $seededProfile 'sentinel'))) {
                    throw 'The upgrade did not preserve the synthetic user-data sentinel.'
                }
            } finally {
                try {
                    if ($changedDefender) {
                        Set-MpPreference -DisableRealtimeMonitoring $originalDefenderPreference -ErrorAction Stop
                        if ((Test-RealtimeProtection) -ne $realtimeBaseline) {
                            throw 'Defender did not return to its baseline state.'
                        }
                    }
                } finally {
                    foreach ($child in $children) { Stop-OwnedProcess $child }
                    if (Test-Path -LiteralPath $seededProfile) {
                        Remove-Item -LiteralPath $seededProfile -Recurse -Force
                    }
                }
            }
        }
    }
} finally {
    @{ event = 'suite-ended'; elapsedMs = $suite.ElapsedMilliseconds } | ConvertTo-Json -Compress
}
