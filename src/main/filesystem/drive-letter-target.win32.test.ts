// Real drive mappings to shares of this computer; needs an administrator, as CI's Windows runner is.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { openAgentInstallerLocation } from '../agent-launch/installation/agent-installer-location'
import { readRawConfiguredInstallerLocation } from '../agent-launch/installation/agent-installer-settings'
import { currentDriveLetterTarget } from './drive-letter-target'
import { checkInternalPath } from './internal-path-check'

const run = (program: string, ...args: string[]): string =>
  execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', program), args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })

describe.runIf(process.platform === 'win32' && process.env.CI)('mapped drives on Windows', () => {
  const shares = ['OrcaCheckA', 'OrcaCheckB'] as const
  const saved = (): string => `HKCU\\Network\\${letter}`
  let root = ''
  let letter = ''
  const map = (share: string): string =>
    run('net.exe', 'use', `${letter}:`, `\\\\localhost\\${share}`, '/persistent:no')
  const unmap = (): string => run('net.exe', 'use', `${letter}:`, '/delete', '/y')
  const env = (): NodeJS.ProcessEnv => ({
    ORCA_MANAGED_SETTINGS_PATH: `${letter}:\\managed-settings.json`
  })
  const configured = (): Promise<string | null> =>
    readRawConfiguredInstallerLocation('claude', { env: env(), platform: 'win32' })

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-mapped-drive-'))
    letter = ['R', 'S', 'T', 'U', 'V'].find((one) => !existsSync(`${one}:\\`)) ?? ''
    for (const share of shares) {
      const folder = join(root, share)
      mkdirSync(join(folder, 'installers'), { recursive: true })
      writeFileSync(
        join(folder, 'managed-settings.json'),
        JSON.stringify({
          agentInstallerLocations: { default: `${letter}:\\installers`, claude: share }
        })
      )
      run('net.exe', 'share', `${share}=${folder}`, '/GRANT:Everyone,READ')
    }
  })
  afterAll(() => {
    for (const end of [
      unmap,
      () => run('reg.exe', 'delete', saved(), '/f'),
      ...shares.map((share) => () => run('net.exe', 'share', share, '/delete', '/y'))
    ]) {
      try {
        end()
      } catch {
        // Already gone.
      }
    }
    rmSync(root, { recursive: true, force: true })
  })

  // Windows takes seconds per mapping, hence the longer timeout.
  it('reads each mapping as it is now, and where it was checked after it changes', async () => {
    expect(await currentDriveLetterTarget('C')).toBeNull()
    expect(await currentDriveLetterTarget(letter)).toBeUndefined()
    expect((await checkInternalPath(`${letter}:\\managed-settings.json`)).ok).toBe(false)

    map('OrcaCheckA')
    // The saved mapping of the same letter names another share, as after a remap for one session.
    run('reg.exe', 'add', saved(), '/v', 'RemotePath', '/d', '\\\\localhost\\OrcaCheckB', '/f')
    expect(await configured()).toBe('OrcaCheckA')
    const first = await checkInternalPath(`${letter}:\\managed-settings.json`)
    expect(first).toEqual({ ok: true, path: '\\\\localhost\\OrcaCheckA\\managed-settings.json' })

    unmap()
    expect((await checkInternalPath(`${letter}:\\managed-settings.json`)).ok).toBe(false)
    map('OrcaCheckB')
    expect(await configured()).toBe('OrcaCheckB')
    expect(first.ok && readFileSync(first.path, 'utf8')).toContain('OrcaCheckA')
  }, 60_000)

  it('opens the installer folder on the share, not by its letter', async () => {
    const openDirectory = vi.fn(async () => '')
    await openAgentInstallerLocation(
      'claude',
      { openDirectory, openExternalUrl: vi.fn(), revealInFileManager: vi.fn() },
      { env: { ORCA_CLAUDE_INSTALLER_LOCATION: `${letter}:\\installers` } }
    )
    expect(openDirectory).toHaveBeenCalledWith('\\\\localhost\\OrcaCheckB\\installers')
  })

  it('follows a folder that stands in for a drive', async () => {
    unmap()
    run('subst.exe', `${letter}:`, root)
    try {
      expect(await checkInternalPath(`${letter}:\\OrcaCheckA`)).toEqual({
        ok: true,
        path: join(root, 'OrcaCheckA')
      })
    } finally {
      run('subst.exe', `${letter}:`, '/d')
    }
  })
})
