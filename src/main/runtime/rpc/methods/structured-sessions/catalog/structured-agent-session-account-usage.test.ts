import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { indexAccountUsageObservations } from '../../../../../../shared/agent-usage/rate-limits/account-usage-observations'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readSessionAccountUsage } from './structured-agent-session-account-usage'

const route = vi.hoisted(() => ({
  guest: false,
  cachedAt: 0,
  home: '/old',
  system: false,
  change: false,
  email: 'system@example.test',
  inherited: ''
}))

vi.mock('../../../../../wsl/filesystem/wsl-guest-windows-drive-path', () => ({
  isWslHostOrcadProcessAsync: async () => route.guest
}))
vi.mock('../creation/structured-agent-session-gate', () => ({}))
vi.mock('../../../../../claude-accounts/profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () =>
    route.guest
      ? undefined
      : {
          userConfigDir: () => (route.cachedAt ? route.home : undefined),
          selectedProfile: () => (route.system ? null : { accountId: 'next' }),
          preparation: () => ({
            configDir: route.home,
            provenance: 'system',
            envPatch: {},
            readingAccount: { accountId: null, runtime: 'host', wslDistro: null }
          }),
          systemDefaultLoginAsync: async () => ({ email: route.email }),
          accountUsagePreparation: () => ({
            configDir: '/next',
            provenance: 'profile:next',
            envPatch: {},
            readingAccount: { accountId: 'next', runtime: 'host', wslDistro: null }
          })
        }
}))
vi.mock('../../../../../rate-limits/providers/claude/claude-non-subscription-auth', () => ({
  claudeUsesNonSubscriptionAuth: async (_dir: string, env: Record<string, string>) =>
    env?.CLAUDE_CODE_USE_VERTEX === '1'
}))
vi.mock('../../../../../rate-limits/providers/claude/claude-active-usage-fetch', () => ({
  fetchActiveClaudeRateLimits: async () => {
    route.email = 'changed@example.test'
    return { provider: 'claude', status: 'ok' }
  }
}))
vi.mock('../../../../agent-session/environment/structured-agent-shell-environment', () => ({
  createStructuredAgentEnvironmentResolvers: () => ({
    resolveBaseEnvironment: async () =>
      route.inherited ? { CLAUDE_CONFIG_DIR: route.inherited } : {}
  })
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CLAUDE_CODE_USE_VERTEX', '0')
})
afterEach(() => {
  route.cachedAt = 0
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  route.guest = false
  route.change = false
  route.email = 'system@example.test'
  route.inherited = ''
  route.system = false
  route.home = '/old'
})

function read(
  provider: string,
  cachedId: string | null = 'old',
  cachedEmail: string | null = null
) {
  const limits = {
    provider,
    status: 'ok',
    session: { utilization: 25 },
    weekly: null,
    usageMetadata: { account: { id: cachedId, email: cachedEmail } }
  }
  const context = {
    record: { provider, accountHome: { path: route.home, variable: 'CLAUDE_CONFIG_DIR' } },
    host: {
      deps: {
        agents: {
          registration: () => ({
            adapter: {
              readAccountUsage: async () => ({
                live: true,
                account: { email: 'live@example.test' },
                rateLimits: limits
              })
            }
          })
        }
      }
    },
    runtime: {
      requireStore: () => ({
        getSettings: () => ({
          claudeOAuthUsageEnabled: route.change,
          agentDefaultEnv:
            route.system && !route.inherited
              ? { claude: { CLAUDE_CONFIG_DIR: `${route.home}/` } }
              : {},
          claudeManagedAccounts: [{ id: 'next', email: 'next@example.test' }]
        })
      }),
      getUsageRateLimits: () => ({
        getState: async () => ({}),
        cachedAccountUsage: () =>
          indexAccountUsageObservations(
            route.cachedAt
              ? {
                  ...limits,
                  updatedAt: route.cachedAt,
                  usageMetadata: {
                    readingAccount: { accountId: null, runtime: 'host', wslDistro: null }
                  }
                }
              : null,
            []
          )
      })
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the account read dependencies are reached.
  const request = context as unknown as Parameters<typeof readSessionAccountUsage>[0]
  return readSessionAccountUsage(request)
}

it('names the selected Claude account even without OAuth usage', async () => {
  expect(await read('claude')).toMatchObject({
    status: 'ok',
    account: { kind: 'managed', email: 'next@example.test' },
    rateLimits: { status: 'unavailable', provider: 'claude' }
  })
})

it('keeps the system account when its launch folder has a trailing separator', async () => {
  route.system = true
  expect(await read('claude')).toMatchObject({
    account: { kind: 'system', email: 'system@example.test' }
  })
})

it('reads a guest default login from the home directory without a profile router', async () => {
  const home = await mkdtemp(join(tmpdir(), 'usage-guest-'))
  try {
    vi.stubEnv('HOME', home)
    vi.stubEnv('USERPROFILE', home)
    vi.clearAllMocks()
    vi.stubEnv('CLAUDE_CONFIG_DIR', '')
    route.home = join(home, '.claude')
    route.guest = true
    await writeFile(
      join(home, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: 'guest@example.test' } })
    )
    expect(await read('claude')).toMatchObject({
      account: { kind: 'shared', email: 'guest@example.test' },
      rateLimits: { status: 'unavailable' }
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

it('discards quota when the system login changes during the read', async () => {
  route.system = true
  route.change = true
  expect(await read('claude')).toEqual({ status: 'failed' })
})

it('uses inherited billing flags but ignores inherited folder pins', async () => {
  route.system = true
  route.inherited = '/other'
  vi.clearAllMocks()
  vi.stubEnv('CLAUDE_CODE_USE_VERTEX', '1')
  expect(await read('claude')).toMatchObject({ account: { kind: 'billing', method: 'apiKey' } })
  vi.clearAllMocks()
  vi.stubEnv('CLAUDE_CODE_USE_VERTEX', '0')
  expect(await read('claude')).toMatchObject({
    account: { kind: 'system', email: 'system@example.test' }
  })
})

it('only reuses system quota newer than the login file revision', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'usage-login-'))
  try {
    route.home = dir
    route.system = true
    await writeFile(
      join(dir, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: route.email } })
    )
    route.cachedAt = 1
    expect(await read('claude')).toMatchObject({ rateLimits: { status: 'unavailable' } })
    route.cachedAt = Number.MAX_SAFE_INTEGER
    expect(await read('claude')).toMatchObject({ rateLimits: { status: 'ok' } })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
