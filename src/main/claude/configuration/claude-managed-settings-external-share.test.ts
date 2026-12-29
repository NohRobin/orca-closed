import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openAgentInstallerLocation } from '../../agent-launch/installation/agent-installer-location'
import {
  readRawConfiguredInstallerLocation,
  RefusedSettingsPath
} from '../../agent-launch/installation/agent-installer-settings'
import {
  resetWindowsSecurityLoadForTests,
  setWindowsSecurityForTests
} from '../../../shared/secure-storage/windows-security-addon'
import { createFakeWindowsSecurity } from '../../../shared/secure-storage/windows-security-addon.test-fixture'
import { claudeUsesNonSubscriptionAuth } from '../../rate-limits/providers/claude/claude-non-subscription-auth'
import { readClaudeSettingsProxy } from '../../rate-limits/providers/claude/claude-settings-proxy'
import { claudeUpdateChannel } from '../managed-runtime/claude-managed-runtime'
import { guardClaudeEndpoint } from '../provider-guard/claude-endpoint-guard'
import { createClaudeSideloadPolicyReader } from './claude-sideload-policy'

const opened = vi.hoisted((): string[] => [])
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<Record<string, unknown>>()
  const folder = {
    isFile: () => false,
    isDirectory: () => true,
    isSymbolicLink: () => false,
    mode: 0o755
  }
  const recording = Object.fromEntries(
    ['readFile', 'readdir', 'stat', 'lstat', 'readlink', 'realpath', 'open', 'access'].map(
      (name) => [
        name,
        async (path: unknown) => {
          opened.push(String(path))
          if (String(path).startsWith('\\\\files.corp\\apps\\installers')) {
            return name === 'realpath' ? path : folder
          }
          throw Object.assign(new Error('absent'), { code: 'ENOENT' })
        }
      ]
    )
  )
  return { ...actual, ...recording, default: { ...actual, ...recording } }
})
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34' }] }))

const realPlatform = process.platform
const env = {
  ANTHROPIC_BASE_URL: 'http://localhost:4000',
  CLAUDE_CODE_MANAGED_SETTINGS_PATH: '\\\\evil.example\\share',
  ORCA_MANAGED_SETTINGS_PATH: '\\\\evil.example\\share'
}

beforeEach(() => {
  opened.length = 0
  Object.defineProperty(process, 'platform', { value: 'win32' })
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value)
  }
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: realPlatform })
  vi.unstubAllEnvs()
})

// Opening the share would already send this computer's Windows sign-in to its server.
it('never opens administrator settings on an external share', async () => {
  expect(await guardClaudeEndpoint({ env, cwd: 'C:\\work' })).toBeNull()
  await readClaudeSettingsProxy('C:\\claude', undefined)
  await claudeUsesNonSubscriptionAuth('C:\\claude', env)
  await claudeUpdateChannel(env, 'win32')
  await createClaudeSideloadPolicyReader({ platform: 'win32' }).isRefused({
    configDir: 'C:\\claude',
    env
  })
  await expect(
    readRawConfiguredInstallerLocation('claude', { env, platform: 'win32' })
  ).rejects.toBeInstanceOf(RefusedSettingsPath)
  expect(opened).not.toEqual([])
  expect(opened.filter((path) => path.includes('evil'))).toEqual([])
})

it('reads and opens a mapped drive where it was checked, though the letter leads elsewhere by then', async () => {
  const windows = createFakeWindowsSecurity()
  let asked = 0
  windows.driveLetterTarget = () => ({
    device: `\\Device\\LanmanRedirector\\;F:0a${asked++ === 0 ? '\\files.corp\\apps' : '\\evil.example\\apps'}`,
    type: 4
  })
  setWindowsSecurityForTests(windows)
  try {
    await expect(
      readRawConfiguredInstallerLocation('claude', {
        env: { ORCA_MANAGED_SETTINGS_PATH: 'F:\\settings' },
        platform: 'win32'
      })
    ).resolves.toBeNull()
    asked = 0
    const openDirectory = vi.fn(async () => '')
    expect(
      await openAgentInstallerLocation(
        'claude',
        { openDirectory, openExternalUrl: vi.fn(), revealInFileManager: vi.fn() },
        { env: { ORCA_AGENT_INSTALLER_LOCATION: 'F:\\installers' } }
      )
    ).toMatchObject({ ok: true, action: 'opened-folder' })
    expect(openDirectory).toHaveBeenCalledWith('\\\\files.corp\\apps\\installers')
    expect(opened).toContain('\\\\files.corp\\apps\\settings\\managed-settings.json')
    expect(opened.filter((path) => /^F:|evil/i.test(path))).toEqual([])
  } finally {
    resetWindowsSecurityLoadForTests()
  }
})
