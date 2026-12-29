import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const powershell = process.env.ORCA_TEST_PWSH ?? 'pwsh'
const available = spawnSync(powershell, ['-NoProfile', '-Command', 'exit 0']).status === 0

it.skipIf(!available)('hides the GitHub token from everything after the download', () => {
  const script = join(import.meta.dirname, 'installed-orca.ps1')
  const { stdout, stderr } = spawnSync(
    powershell,
    [
      '-NoProfile',
      '-Command',
      `$ErrorActionPreference = 'Stop'
       function gh { $global:LASTEXITCODE = 0; if ($args[1] -eq 'list') { "v0.0.1:$env:GH_TOKEN" } }
       . '${script}'
       Save-PreviousRelease 'team/repo' '9.9.9' '.'
       "after:$env:GH_TOKEN$env:GITHUB_TOKEN"`
    ],
    { encoding: 'utf8', env: { ...process.env, GH_TOKEN: 'fake-gh', GITHUB_TOKEN: 'fake-actions' } }
  )
  expect(stderr).toBe('')
  // The download itself still had it.
  expect(stdout.trim().split(/\r?\n/)).toEqual(['v0.0.1:fake-gh', 'after:'])
})
