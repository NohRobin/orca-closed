import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import { DEFAULT_STATUS_BAR_ITEMS } from '../../../shared/status-bar/status-bar-defaults'
import type { StatusBarItem } from '../../../shared/ui-chrome/ui-chrome-types'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { resolveProviderUsagePolicy } from '../../providers/accounts/provider-usage-policy'
import { fetchActiveClaudeRateLimits } from '../providers/claude/claude-active-usage-fetch'
import { fetchInactiveClaudeAccountUsage } from '../providers/claude/claude-managed-account-usage'
import { fetchOpenCodeGoUsage } from '../providers/opencode-go/opencode-go-usage-source-selection'
import { RateLimitService } from './rate-limit-service'
import { CLAUDE_NON_SUBSCRIPTION_USAGE_MESSAGE } from '../providers/claude/claude-usage-result'

const { okReading } = vi.hoisted(() => ({
  okReading: (provider: ProviderRateLimits['provider'], usedPercent = 25): ProviderRateLimits => ({
    provider,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: Date.now(),
    error: null,
    status: 'ok'
  })
}))

vi.mock('../providers/claude/claude-active-usage-fetch', () => ({
  fetchActiveClaudeRateLimits: vi.fn()
}))
vi.mock('../providers/claude/claude-managed-account-usage', () => ({
  fetchInactiveClaudeAccountUsage: vi.fn()
}))
vi.mock('../providers/opencode-go/opencode-go-usage-source-selection', () => ({
  fetchOpenCodeGoUsage: vi.fn()
}))

const START_MS = Date.parse('2026-11-30T12:00:00Z')

type PolicyHarnessState = {
  disabledTuiAgents: TuiAgent[]
  statusBarVisible?: boolean
  statusBarItems?: StatusBarItem[]
  claudeManagedAccounts?: { id: string }[]
}

function wirePolicy(service: RateLimitService, state: PolicyHarnessState) {
  service.setProviderUsagePolicyResolver((provider, context) =>
    resolveProviderUsagePolicy(
      provider,
      {
        disabledTuiAgents: state.disabledTuiAgents,
        claudeManagedAccounts: state.claudeManagedAccounts ?? []
      },
      {
        statusBarVisible: state.statusBarVisible ?? true,
        statusBarItems: state.statusBarItems ?? DEFAULT_STATUS_BAR_ITEMS
      },
      context
    )
  )
}

describe('RateLimitService provider refresh races', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START_MS)
    vi.mocked(fetchActiveClaudeRateLimits)
      .mockReset()
      .mockImplementation(async () => okReading('claude', 11))
    vi.mocked(fetchInactiveClaudeAccountUsage)
      .mockReset()
      .mockImplementation(async () => okReading('claude', 12))
    vi.mocked(fetchOpenCodeGoUsage)
      .mockReset()
      .mockImplementation(async () => okReading('opencode-go', 33))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('clears live subscription windows once Claude switches to API-key billing', async () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '')
    const service = new RateLimitService()
    wirePolicy(service, { disabledTuiAgents: [] })
    await service.refresh(['claude'])
    const resetsAt = START_MS / 1000 + 3600
    service.ingestLiveClaudeRateLimits({
      configDir: null,
      fiveHour: { used_percentage: 40, resets_at: resetsAt },
      sevenDay: { used_percentage: 10, resets_at: resetsAt }
    })
    expect((await service.getState()).claude?.usageMetadata?.source).toBe('live-session')
    vi.mocked(fetchActiveClaudeRateLimits).mockResolvedValueOnce({
      provider: 'claude',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: CLAUDE_NON_SUBSCRIPTION_USAGE_MESSAGE,
      status: 'error',
      usageMetadata: {
        failureKind: 'usage-unavailable',
        authProvenance: 'system',
        attemptedSources: []
      }
    })
    expect((await service.refresh(['claude'])).claude).toMatchObject({
      status: 'error',
      session: null,
      weekly: null
    })
    vi.unstubAllEnvs()
  })

  it('drains scoped System-default refreshes queued behind a global refresh', async () => {
    const service = new RateLimitService()
    wirePolicy(service, {
      disabledTuiAgents: ['claude', 'claude-agent-teams'],
      statusBarVisible: false
    })
    const opencode = Promise.withResolvers<ProviderRateLimits>()
    vi.mocked(fetchOpenCodeGoUsage).mockReturnValueOnce(opencode.promise)
    const global = service.refresh()
    const scoped = service.refresh(['claude'])
    opencode.resolve(okReading('opencode-go', 33))
    await global
    expect(await scoped).toMatchObject({
      claude: { session: { usedPercent: 11 } }
    })

    expect(await service.refresh()).toMatchObject({
      claude: { session: { usedPercent: 11 } }
    })
    expect(fetchActiveClaudeRateLimits).toHaveBeenCalledTimes(1)
  })

  it('keeps the latest explicit account readings through a later global refresh', async () => {
    const service = new RateLimitService()
    wirePolicy(service, {
      disabledTuiAgents: ['opencode', 'opencode2'],
      statusBarVisible: false
    })
    await service.refreshOpenCodeGo()
    expect(await service.refresh()).toMatchObject({
      opencodeGo: { session: { usedPercent: 33 } }
    })
    expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)
  })

  it('refreshes the selected Claude account now and the stale saved reading on submenu open', async () => {
    const service = new RateLimitService()
    service.setInactiveClaudeAccountsResolver(() => [{ id: 'saved' }])
    await service.fetchInactiveClaudeAccountsOnOpen()
    vi.setSystemTime(START_MS + 61_000)
    vi.mocked(fetchInactiveClaudeAccountUsage).mockResolvedValue(okReading('claude', 47))

    const readSaved = vi.spyOn(service, 'fetchInactiveClaudeAccountsOnOpen')
    let savedUsage: number | undefined
    const unsubscribe = service.onStateChange(({ rateLimits }) => {
      savedUsage =
        rateLimits.inactiveClaudeAccounts[0]?.rateLimits?.session?.usedPercent ?? undefined
    })
    const state = await service.refresh(['claude'])
    expect(state.claude?.session?.usedPercent).toBe(11)
    expect(readSaved).not.toHaveBeenCalled()
    await service.fetchInactiveClaudeAccountsOnOpen()
    await vi.waitFor(() => expect(savedUsage).toBe(47))
    unsubscribe()
  })

  it('does not probe hidden native-chat previews with the Claude TUI and paired stream enabled', async () => {
    const service = new RateLimitService()
    wirePolicy(service, { disabledTuiAgents: [], statusBarVisible: false })
    const release = service.addUsageViewer()
    service.setInactiveClaudeAccountsResolver(() => [{ id: 'saved' }])
    await service.fetchInactiveClaudeAccountsOnOpen(true)
    expect((await service.getState()).inactiveClaudeAccounts).toEqual([])
    expect(fetchInactiveClaudeAccountUsage).not.toHaveBeenCalled()

    await service.fetchInactiveClaudeAccountsOnOpen()
    expect((await service.getState()).inactiveClaudeAccounts).toMatchObject([
      { accountId: 'saved', rateLimits: { session: { usedPercent: 12 } } }
    ])
    release()
  })

  it('settles queued refreshes if the current cycle loses its resolver', async () => {
    const service = new RateLimitService()
    const auth = Promise.withResolvers<ClaudeRuntimeAuthPreparation>()
    service.setClaudeAuthPreparationResolver(vi.fn().mockReturnValueOnce(auth.promise))
    const failure = new Error('Credential source closed')
    const global = service.refresh().catch((error: unknown) => error)
    let queuedError: unknown
    void service.refreshOpenCodeGo().catch((error: unknown) => {
      queuedError = error
    })
    auth.reject(failure)
    expect(await global).toBe(failure)
    await Promise.resolve()
    expect(queuedError).toBe(failure)
    expect((await service.refreshOpenCodeGo()).opencodeGo?.session?.usedPercent).toBe(33)
    expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)
  })

  it('stops preparation after a cycle is cancelled during Claude auth preparation', async () => {
    const service = new RateLimitService()
    const entered = Promise.withResolvers<void>()
    const auth = Promise.withResolvers<ClaudeRuntimeAuthPreparation>()
    service.setClaudeAuthPreparationResolver(() => {
      entered.resolve()
      return auth.promise
    })
    const openCodeCredentials = vi.fn(async () => '')
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      openCodeCredentials
    )
    const pending = service.refresh()
    await entered.promise
    service.stop()
    auth.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
    await pending
    expect(openCodeCredentials).not.toHaveBeenCalled()
  })

  it('settles a refresh queued after stop() while the aborted cycle unwinds', async () => {
    const service = new RateLimitService()
    const entered = Promise.withResolvers<void>()
    const auth = Promise.withResolvers<ClaudeRuntimeAuthPreparation>()
    service.setClaudeAuthPreparationResolver(() => {
      entered.resolve()
      return auth.promise
    })
    const pending = service.refresh()
    await entered.promise
    service.stop()
    let queuedSettled = false
    void service.refreshOpenCodeGo().then(() => {
      queuedSettled = true
    })
    auth.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
    await pending
    await vi.waitFor(() => expect(queuedSettled).toBe(true))
    expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()
  })

  it('skips late credential revalidation for providers hidden while a sibling is pending', async () => {
    const service = new RateLimitService()
    const settings: PolicyHarnessState = { disabledTuiAgents: [] }
    wirePolicy(service, settings)
    const claude = vi.fn(async () => ({ envPatch: {}, provenance: 'system', configDir: '/claude' }))
    const opencodeStarted = Promise.withResolvers<void>()
    const opencode = Promise.withResolvers<ProviderRateLimits>()
    service.setClaudeAuthPreparationResolver(claude)
    vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce(() => {
      opencodeStarted.resolve()
      return opencode.promise
    })
    const pending = service.refresh()
    await opencodeStarted.promise
    settings.disabledTuiAgents = ['claude', 'claude-agent-teams']
    service.reconcileProviderUsage()
    opencode.resolve(okReading('opencode-go', 33))
    expect((await pending).opencodeGo?.session?.usedPercent).toBe(33)
    expect(claude).toHaveBeenCalledTimes(1)
  })

  it('settles configured-only credential probes against the policy that is current at completion', async () => {
    const service = new RateLimitService()
    const settings: PolicyHarnessState = { disabledTuiAgents: ['opencode', 'opencode2'] }
    wirePolicy(service, settings)
    const entered = Promise.withResolvers<void>()
    const key = Promise.withResolvers<string>()
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      () => {
        entered.resolve()
        return key.promise
      }
    )
    const pending = service.refresh()
    await entered.promise
    settings.disabledTuiAgents = []
    service.reconcileProviderUsage()
    key.resolve('')
    expect((await pending).opencodeGo?.session?.usedPercent).toBe(33)
  })

  it('preserves settled readings when a pending cycle loses its provider signals', async () => {
    const service = new RateLimitService()
    const settings: PolicyHarnessState = { disabledTuiAgents: [] }
    wirePolicy(service, settings)
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: 'session=demo', workspaceIdOverride: '' }),
      async () => ''
    )
    await service.refresh()
    const entered = Promise.withResolvers<void>()
    const auth = Promise.withResolvers<ClaudeRuntimeAuthPreparation>()
    service.setClaudeAuthPreparationResolver(() => {
      entered.resolve()
      return auth.promise
    })
    const pending = service.refresh()
    await entered.promise
    settings.statusBarVisible = false
    service.reconcileProviderUsage()
    settings.statusBarVisible = true
    settings.disabledTuiAgents = ['opencode', 'opencode2']
    service.reconcileProviderUsage()
    auth.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
    expect(await pending).toMatchObject({
      opencodeGo: { session: { usedPercent: 33 } }
    })
  })

  it('settles a loading OpenCode Go slot when its policy becomes configured-only', async () => {
    const service = new RateLimitService()
    const policy: PolicyHarnessState = { disabledTuiAgents: [] }
    wirePolicy(service, policy)
    const started = Promise.withResolvers<void>()
    const reading = Promise.withResolvers<ProviderRateLimits>()
    vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce(() => {
      started.resolve()
      return reading.promise
    })
    const pending = service.refresh()
    await started.promise
    expect((await service.getState()).opencodeGo?.status).toBe('fetching')
    policy.disabledTuiAgents = ['opencode', 'opencode2']
    service.reconcileProviderUsage()
    reading.resolve(okReading('opencode-go'))
    expect((await pending).opencodeGo?.status).toBe('unavailable')
  })

  it('invalidates a credential probe when its unavailable slot is hidden and re-enabled', async () => {
    const service = new RateLimitService()
    const policy: PolicyHarnessState = { disabledTuiAgents: ['opencode', 'opencode2'] }
    wirePolicy(service, policy)
    const entered = Promise.withResolvers<void>()
    const key = Promise.withResolvers<string>()
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      vi
        .fn()
        .mockResolvedValueOnce('')
        .mockImplementationOnce(() => {
          entered.resolve()
          return key.promise
        })
    )
    expect((await service.refresh()).opencodeGo?.status).toBe('unavailable')
    const pending = service.refresh()
    await entered.promise
    policy.statusBarVisible = false
    service.reconcileProviderUsage()
    policy.statusBarVisible = true
    service.reconcileProviderUsage()
    key.resolve('discarded-key')
    await pending
    expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()
  })
})
