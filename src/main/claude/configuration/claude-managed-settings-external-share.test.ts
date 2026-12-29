import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  readRawConfiguredInstallerLocation,
  RefusedSettingsPath
} from '../../agent-launch/installation/agent-installer-settings'
import { claudeUsesNonSubscriptionAuth } from '../../rate-limits/providers/claude/claude-non-subscription-auth'
import { readClaudeSettingsProxy } from '../../rate-limits/providers/claude/claude-settings-proxy'
import { claudeUpdateChannel } from '../managed-runtime/claude-managed-runtime'
import { guardClaudeEndpoint } from '../provider-guard/claude-endpoint-guard'
import { createClaudeSideloadPolicyReader } from './claude-sideload-policy'

const opened = vi.hoisted(() => [] as string[])
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<Record<string, unknown>>()
  const recording = Object.fromEntries(
    ['readFile', 'readdir', 'stat', 'lstat', 'readlink', 'realpath', 'open', 'access'].map(
      (name) => [
        name,
        async (path: unknown) => {
          opened.push(String(path))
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
