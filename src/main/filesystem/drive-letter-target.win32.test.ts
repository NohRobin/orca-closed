// Real drive mappings to shares of this computer; needs an administrator, as CI's Windows runner is.
// It undoes only what it made itself, as the computer may have mappings and shares of its own.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadWindowsSecurityAsync } from '../../shared/secure-storage/windows-security-addon'
import { openAgentInstallerLocation } from '../agent-launch/installation/agent-installer-location'
import { readRawConfiguredInstallerLocation } from '../agent-launch/installation/agent-installer-settings'
import { currentDriveLetterTarget } from './drive-letter-target'
import { checkInternalPath } from './internal-path-check'

const run = (program: string, ...args: string[]): string =>
  execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', program), args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })

/** The subkeys of a registry key, null without that key. Any other failure to read it throws. */
function subkeys(parent: string, name: string): string[] | null {
  const names = (key: string): string[] =>
    run('reg.exe', 'query', key)
      .split(/\r?\n/)
      .filter((line) => line.startsWith('HKEY_'))
      .map((line) => line.trim().split('\\').at(-1) ?? '')
  return names(parent).includes(name) ? names(`${parent}\\${name}`) : null
}

/** A letter that is neither in use nor saved for a mapping that is disconnected right now. */
async function unusedLetter(): Promise<string> {
  const loaded = await loadWindowsSecurityAsync()
  if ('error' in loaded) {
    throw new Error(`The letters in use can't be told: ${loaded.error}`)
  }
  const saved = subkeys('HKCU', 'Network')?.map((one) => one.toUpperCase()) ?? []
  const free = ['R', 'S', 'T', 'U', 'V'].find(
    (one) => !saved.includes(one) && loaded.addon.driveLetterTarget(one) === null
  )
  if (!free) {
    throw new Error('Every drive letter this could use is taken')
  }
  return free
}

/** Undoes every one of them, and fails when something was left behind. */
function undoAll(steps: readonly (() => void)[]): void {
  const failures = steps.flatMap((undo) => {
    try {
      undo()
      return []
    } catch (error) {
      return [error]
    }
  })
  if (failures.length > 0) {
    throw new AggregateError(failures, 'Something this test made could not be removed')
  }
}

describe.runIf(process.platform === 'win32' && process.env.CI)('mapped drives on Windows', () => {
  const id = randomBytes(4).toString('hex')
  const shareA = `OrcaCheckA${id}`
  const shareB = `OrcaCheckB${id}`
  let root = ''
  let letter = ''
  let mapped = false
  const undoShares: (() => void)[] = []
  let undoLetter: (() => void)[] = []

  const map = (share: string): void => {
    run('net.exe', 'use', `${letter}:`, `\\\\localhost\\${share}`, '/persistent:no')
    mapped = true
  }
  const unmap = (): void => {
    if (mapped) {
      run('net.exe', 'use', `${letter}:`, '/delete', '/y')
      mapped = false
    }
  }
  /** Saves a mapping of the letter to another share than its current one, as after a remap for one session. */
  const saveMapping = (share: string): void => {
    const key = `HKCU\\Network\\${letter}`
    run('reg.exe', 'add', key, '/v', 'RemotePath', '/d', `\\\\localhost\\${share}`)
    undoLetter.push(() => {
      // Ending the mapping may have removed it already.
      if (subkeys('HKCU', 'Network')?.includes(letter)) {
        run('reg.exe', 'delete', key, '/f')
      }
    })
  }
  const configured = (): Promise<string | null> =>
    readRawConfiguredInstallerLocation('claude', {
      env: { ORCA_MANAGED_SETTINGS_PATH: `${letter}:\\managed-settings.json` },
      platform: 'win32'
    })

  beforeAll(async () => {
    letter = await unusedLetter()
    root = mkdtempSync(join(tmpdir(), 'orca-mapped-drive-'))
    const reader = `${process.env.USERDOMAIN}\\${userInfo().username}`
    for (const share of [shareA, shareB]) {
      const folder = join(root, share)
      mkdirSync(join(folder, 'installers'), { recursive: true })
      writeFileSync(
        join(folder, 'managed-settings.json'),
        JSON.stringify({
          agentInstallerLocations: { default: `${letter}:\\installers`, claude: share }
        })
      )
      run('net.exe', 'share', `${share}=${folder}`, `/GRANT:${reader},READ`)
      undoShares.push(() => run('net.exe', 'share', share, '/delete', '/y'))
    }
  })
  afterEach(() => {
    const undo = [unmap, ...undoLetter]
    undoLetter = []
    undoAll(undo)
  })
  afterAll(() => {
    undoAll(undoShares)
    if (root) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  // Windows takes seconds per mapping, hence the longer timeout.
  it('reads each mapping as it is now, and where it was checked after it changes', async () => {
    expect(await currentDriveLetterTarget('C')).toBeNull()
    expect(await currentDriveLetterTarget(letter)).toBeUndefined()
    expect((await checkInternalPath(`${letter}:\\managed-settings.json`)).ok).toBe(false)

    map(shareA)
    saveMapping(shareB)
    expect(await configured()).toBe(shareA)
    const first = await checkInternalPath(`${letter}:\\managed-settings.json`)
    expect(first).toEqual({ ok: true, path: `\\\\localhost\\${shareA}\\managed-settings.json` })

    unmap()
    expect((await checkInternalPath(`${letter}:\\managed-settings.json`)).ok).toBe(false)
    map(shareB)
    expect(await configured()).toBe(shareB)
    expect(first.ok && readFileSync(first.path, 'utf8')).toContain(shareA)
  }, 60_000)

  // The same: one mapping made and ended.
  it('opens the installer folder on the share, not by its letter', async () => {
    map(shareB)
    const openDirectory = vi.fn(async () => '')
    await openAgentInstallerLocation(
      'claude',
      { openDirectory, openExternalUrl: vi.fn(), revealInFileManager: vi.fn() },
      { env: { ORCA_CLAUDE_INSTALLER_LOCATION: `${letter}:\\installers` } }
    )
    expect(openDirectory).toHaveBeenCalledWith(`\\\\localhost\\${shareB}\\installers`)
  }, 60_000)

  it('follows a folder that stands in for a drive', async () => {
    run('subst.exe', `${letter}:`, root)
    undoLetter.push(() => run('subst.exe', `${letter}:`, '/d'))
    expect(await checkInternalPath(`${letter}:\\${shareA}`)).toEqual({
      ok: true,
      path: join(root, shareA)
    })
  })
})
