import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import { RateLimitService } from './rate-limit-service'

const { claudeFetch } = vi.hoisted(() => ({
  claudeFetch: vi.fn()
}))

vi.mock('../providers/claude/claude-active-usage-fetch', () => ({
  fetchActiveClaudeRateLimits: claudeFetch
}))

function ok(provider: 'claude', usedPercent: number): ProviderRateLimits {
  return {
    provider,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok'
  }
}

const preparation: ClaudeRuntimeAuthPreparation = {
  configDir: '/home/u/.claude',
  envPatch: {},
  provenance: 'wsl:Ubuntu'
}

const ubuntu = { runtime: 'wsl', wslDistro: 'Ubuntu' } as const
const onlyClaude = ['claude'] as const
const realPlatform = process.platform

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

beforeEach(() => setPlatform('win32'))
afterEach(() => setPlatform(realPlatform))

it('reads a WSL distro usage without switching the desktop fetch target or publishing state', async () => {
  claudeFetch.mockResolvedValue(ok('claude', 42))
  const claudeTargets: unknown[] = []
  const service = new RateLimitService()
  service.setClaudeAuthPreparationResolver(async (target) => {
    claudeTargets.push(target)
    return preparation
  })

  const read = await service.readUsageForRuntimeTarget(ubuntu, onlyClaude, () => ({
    claude: 'a'
  }))
  expect(read.claude).toEqual({ accountId: 'a', reading: ok('claude', 42) })
  expect(claudeTargets).toEqual([ubuntu])

  // The desktop's own fetch target and published state stay untouched by the read.
  const state = await service.getState()
  expect(state.claude).toBeNull()
  expect(state.claudeTarget).toEqual({ runtime: 'host', wslDistro: null })
})

it('reads System default in WSL on an explicit request while automatic reads remain gated', async () => {
  claudeFetch.mockClear().mockResolvedValue(ok('claude', 42))
  const service = new RateLimitService()
  service.setProviderUsagePolicyResolver(() => 'disabled')
  service.setClaudeAuthPreparationResolver(async () => preparation)
  const selection = () => ({ claude: null })

  expect(await service.readUsageForRuntimeTarget(ubuntu, onlyClaude, selection)).toEqual({
    claude: { accountId: null, reading: null }
  })
  expect(claudeFetch).not.toHaveBeenCalled()
  expect(await service.readUsageForRuntimeTarget(ubuntu, onlyClaude, selection, true)).toEqual({
    claude: { accountId: null, reading: ok('claude', 42) }
  })

  expect((await service.refreshClaudeForTarget(ubuntu, true)).claude?.session?.usedPercent).toBe(42)
  await service.refreshClaudeForTarget(ubuntu)
  expect(claudeFetch).toHaveBeenCalledTimes(2)

  service.setClaudeOAuthUsageEnabledResolver(() => false)
  expect(await service.readUsageForRuntimeTarget(ubuntu, ['claude'], selection)).toEqual({
    claude: { accountId: null, reading: null }
  })
})

it('labels a reading taken across a switch with the account actually read, or drops it', async () => {
  claudeFetch.mockResolvedValue(ok('claude', 42))
  const service = new RateLimitService()
  // The resolvers re-read settings after the switch, so they read account B.
  service.setClaudeAuthPreparationResolver(async () => ({
    ...preparation,
    readingAccount: { accountId: 'b', ...ubuntu }
  }))
  const selections = [{ claude: 'a' }, { claude: 'b' }]

  const read = await service.readUsageForRuntimeTarget(ubuntu, onlyClaude, () =>
    selections.shift()!
  )
  expect(read.claude?.accountId).toBe('b')

  // An explicit System default reading stays System default across a switch.
  service.setClaudeAuthPreparationResolver(async () => ({
    ...preparation,
    readingAccount: { accountId: null, ...ubuntu }
  }))
  const next = [{ claude: null }, { claude: 'a' }]
  const res = await service.readUsageForRuntimeTarget(ubuntu, ['claude'], () => next.shift()!)
  expect(res.claude?.accountId).toBeNull()
})

it('fails a WSL read closed off Windows but leaves a Windows distro-less target to the resolvers', async () => {
  claudeFetch.mockResolvedValue(ok('claude', 42))
  const claudeTargets: unknown[] = []
  const service = new RateLimitService()
  service.setClaudeAuthPreparationResolver(async (target) => {
    claudeTargets.push(target)
    return preparation
  })
  const selection = () => ({ claude: null })
  const anyDistro = { runtime: 'wsl', wslDistro: null } as const

  const windows = await service.readUsageForRuntimeTarget(anyDistro, ['claude'], selection)
  expect(windows.claude?.reading?.session?.usedPercent).toBe(42)
  expect(claudeTargets).toEqual([anyDistro])

  setPlatform('darwin')
  const mac = await service.readUsageForRuntimeTarget(ubuntu, ['claude'], selection)
  expect(mac.claude?.reading?.status).toBe('error')
  expect(mac.claude?.reading?.session).toBeNull()
  expect(claudeTargets).toHaveLength(1)
})

it('reads only the providers it knows', async () => {
  const service = new RateLimitService()
  const probed: unknown[] = []
  service.setClaudeAuthPreparationResolver(async (target) => {
    probed.push(target)
    return preparation
  })
  const untrusted: unknown = ['grok']
  const providers = Array.isArray(untrusted) ? untrusted : []
  await service.readUsageForRuntimeTarget(ubuntu, providers, () => ({ claude: null }))
  expect(probed).toEqual([])
})
