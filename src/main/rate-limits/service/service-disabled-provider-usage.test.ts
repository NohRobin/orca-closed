import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { DEFAULT_STATUS_BAR_ITEMS } from '../../../shared/status-bar/status-bar-defaults'
import type { StatusBarItem } from '../../../shared/ui-chrome/ui-chrome-types'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { resolveProviderUsagePolicy } from '../../providers/accounts/provider-usage-policy'
import { fetchActiveClaudeRateLimits } from '../providers/claude/claude-active-usage-fetch'
import { fetchInactiveClaudeAccountUsage } from '../providers/claude/claude-managed-account-usage'
import { fetchOpenCodeGoUsage } from '../providers/opencode-go/opencode-go-usage-source-selection'
import { RateLimitService } from './rate-limit-service'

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

function createMockWindow(focused = true) {
  let isFocused = focused
  const emitter = new EventEmitter()
  const win = Object.assign(emitter, {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    isFocused: () => isFocused,
    webContents: { send: vi.fn() },
    setFocused: (next: boolean) => {
      isFocused = next
    }
  })
  return win
}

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

describe('RateLimitService disabled and hidden provider usage gating', () => {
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
    vi.useRealTimers()
  })

  it('skips fetches and credential probes for disabled or hidden providers across refresh, focus, and targeted reads', async () => {
    const service = new RateLimitService()
    const claudeAuth = vi.fn(async () => ({
      envPatch: {},
      provenance: 'system',
      configDir: '/claude'
    }))
    const openCodeConfig = vi.fn(() => ({ sessionCookie: '', workspaceIdOverride: '' }))

    service.setClaudeAuthPreparationResolver(claudeAuth)
    service.setOpenCodeGoConfigResolver(openCodeConfig, async () => '')
    service.setInactiveClaudeAccountsResolver(() => [{ id: 'claude-2' }])

    wirePolicy(service, {
      disabledTuiAgents: ['claude', 'claude-agent-teams', 'opencode', 'opencode2'],
      statusBarVisible: false
    })

    const win = createMockWindow(true)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements the BrowserWindow surface attach() uses.
    service.attach(win as unknown as BrowserWindow)

    try {
      // Background refreshIfStale and window focus skip disabled/hidden providers and their probes.
      const state: RateLimitState = await service.refreshIfStale()
      expect(state.claude?.status).toBe('unavailable')
      expect(state.opencodeGo?.status).toBe('unavailable')

      expect(claudeAuth).not.toHaveBeenCalled()
      expect(openCodeConfig).not.toHaveBeenCalled()
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

      // Explicit refresh with no saved credentials still sends zero network requests for disabled providers.
      await service.refresh()
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

      // Secondary preview/target paths skip disabled Claude without probing credentials.
      await service.fetchInactiveClaudeAccountsOnOpen()
      expect(fetchInactiveClaudeAccountUsage).not.toHaveBeenCalled()
      expect(
        await service.readUsageForRuntimeTarget(
          { runtime: 'host', wslDistro: null },
          ['claude'],
          () => ({
            claude: null
          })
        )
      ).toEqual({
        claude: { accountId: null, reading: null }
      })

      // Active native-chat quota recovery keeps working even when the TUI agent is disabled.
      expect(service.requestUsageReading('claude')).toBe(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(fetchActiveClaudeRateLimits).toHaveBeenCalledTimes(1)

      // Window focus while all providers are disabled must not re-run a cycle.
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      win.emit('focus')
      await vi.advanceTimersByTimeAsync(0)
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('preserves separately configured OpenCode Go usage while visible and skips unconfigured CLI fallback', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['opencode', 'opencode2'],
      statusBarVisible: true,
      statusBarItems: [...DEFAULT_STATUS_BAR_ITEMS]
    }
    let opencodeCookie = ''
    const openCodeConfig = vi.fn(() => ({
      sessionCookie: opencodeCookie,
      workspaceIdOverride: ''
    }))

    service.setOpenCodeGoConfigResolver(openCodeConfig, async () => '')
    wirePolicy(service, policyState)

    try {
      // Without saved credentials, disabled agents skip CLI fallback and do not re-probe on repeated focus.
      const unconfigured = await service.refresh()
      expect(unconfigured.opencodeGo?.status).toBe('unavailable')
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

      openCodeConfig.mockClear()
      await service.refreshIfStale()
      expect(openCodeConfig).not.toHaveBeenCalled()

      // Saving separately configured credentials resumes usage while the status bar shows them.
      opencodeCookie = 'session=abc'
      service.invalidateOpenCodeGoCredentialState()
      const configured = await service.refresh()
      expect(configured.opencodeGo?.session?.usedPercent).toBe(33)
      expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)

      // Hiding the status bar with no paired viewer stops both background and global refresh.
      policyState.statusBarVisible = false
      service.reconcileProviderUsage()
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      const hidden = await service.refresh()
      expect(hidden.opencodeGo?.status).toBe('unavailable')
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

      // Dedicated single-provider refreshes from Settings > Accounts still refresh when hidden.
      const forcedOpenCode = await service.refreshOpenCodeGo()
      expect(forcedOpenCode.opencodeGo?.session?.usedPercent).toBe(33)
      expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)
    } finally {
      service.stop()
    }
  })

  it('preserves managed Claude accounts for paired viewers and stops on disconnect', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['claude', 'claude-agent-teams'],
      statusBarVisible: false,
      claudeManagedAccounts: [{ id: 'claude-1' }]
    }
    wirePolicy(service, policyState)

    try {
      // No desktop status bar and no paired viewer: Claude does not fetch.
      const unwatched = await service.refresh()
      expect(unwatched.claude?.status).toBe('unavailable')
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()

      // A paired viewer shows separately configured accounts.
      const releaseViewer = service.addUsageViewer()
      try {
        const watched = await service.refreshIfStale()
        expect(watched.claude?.session?.usedPercent).toBe(11)
      } finally {
        releaseViewer()
      }

      // Quick paired reconnect within MIN_REFETCH_MS restores fresh readings with zero fetches.
      vi.mocked(fetchActiveClaudeRateLimits).mockClear()
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      const releaseReconnect = service.addUsageViewer()
      try {
        const reconnected = await service.refreshIfStale()
        expect(reconnected.claude?.session?.usedPercent).toBe(11)
        expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
        expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()
      } finally {
        releaseReconnect()
      }

      // Disconnecting the paired viewer settles it back to unavailable and stops further fetches.
      const afterDisconnect = await service.refresh()
      expect(afterDisconnect.claude?.status).toBe('unavailable')
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('skips Claude fetcher disabled during auth preparation', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: [],
      statusBarVisible: true,
      statusBarItems: [...DEFAULT_STATUS_BAR_ITEMS]
    }
    const authGate = Promise.withResolvers<{
      envPatch: Record<string, string>
      provenance: string
      configDir: string
    }>()
    service.setClaudeAuthPreparationResolver(() => authGate.promise)
    wirePolicy(service, policyState)

    try {
      // Disable Claude while auth preparation is still awaiting: fetcher must never start.
      const pendingRefresh = service.refresh()
      await vi.advanceTimersByTimeAsync(0)
      policyState.disabledTuiAgents = ['claude', 'claude-agent-teams']
      service.reconcileProviderUsage()
      authGate.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
      const refreshed = await pendingRefresh
      expect(refreshed.claude?.status).toBe('unavailable')
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('queues a follow-up refresh when a provider is re-enabled mid-cycle', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['claude', 'claude-agent-teams'],
      statusBarVisible: true,
      statusBarItems: [...DEFAULT_STATUS_BAR_ITEMS],
      claudeManagedAccounts: []
    }
    const win = createMockWindow(true)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements the BrowserWindow surface attach() uses.
    service.attach(win as unknown as BrowserWindow)
    wirePolicy(service, policyState)

    try {
      const openCodeGate = Promise.withResolvers<ProviderRateLimits>()
      vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce(() => openCodeGate.promise)
      const inFlight = service.refresh()
      await vi.advanceTimersByTimeAsync(0)

      // Re-enabling Claude while the full cycle is in flight queues a follow-up cycle and keeps it enabled.
      policyState.disabledTuiAgents = []
      service.reconcileProviderUsage()
      openCodeGate.resolve(okReading('opencode-go', 33))
      await inFlight
      await vi.advanceTimersByTimeAsync(0)

      const settled = await service.getState()
      expect(settled.opencodeGo?.session?.usedPercent).toBe(33)
      expect(settled.claude?.session?.usedPercent).toBe(11)
      expect(fetchActiveClaudeRateLimits).toHaveBeenCalledTimes(1)
    } finally {
      service.stop()
    }
  })

  it('keeps configured-only negative skips across paired reconnects and preserves Claude Retry-After', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['opencode', 'opencode2'],
      statusBarVisible: false
    }
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      async () => ''
    )
    wirePolicy(service, policyState)

    try {
      // Populate a Claude reading with an active Retry-After.
      vi.mocked(fetchActiveClaudeRateLimits).mockResolvedValueOnce({
        ...okReading('claude', 100),
        usageMetadata: { retryAtMs: START_MS + 600_000 }
      })
      const firstViewer = service.addUsageViewer()
      await service.refreshIfStale()
      firstViewer()

      // 10 paired reconnects within MIN_REFETCH_MS with absent OpenCode credentials must refetch nothing.
      vi.mocked(fetchActiveClaudeRateLimits).mockClear()
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      for (let i = 0; i < 10; i++) {
        const release = service.addUsageViewer()
        await service.refreshIfStale()
        release()
      }
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

      // Disabling Claude preserves its suspended Retry-After deadline and readable snapshot for native-chat recovery.
      policyState.disabledTuiAgents = ['claude', 'claude-agent-teams', 'opencode', 'opencode2']
      service.reconcileProviderUsage()
      expect(service.requestUsageReading('claude')).toBe(false)
      expect(service.usageReading('claude')?.session?.usedPercent).toBe(100)
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('supports dedicated refreshOpenCodeGo, avoids no-op viewer queueing, and aborts target reads on disable', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['opencode', 'opencode2'],
      statusBarVisible: false
    }
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      async () => ''
    )
    wirePolicy(service, policyState)

    try {
      const opencodeState = await service.refreshOpenCodeGo()
      expect(opencodeState.opencodeGo?.session?.usedPercent).toBe(33)
      expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)

      // Connecting a paired viewer mid-cycle when no provider policy changes must not queue a second full cycle.
      policyState.disabledTuiAgents = []
      policyState.statusBarVisible = true
      policyState.statusBarItems = [...DEFAULT_STATUS_BAR_ITEMS]
      service.reconcileProviderUsage()
      const holdOpenCode = Promise.withResolvers<ProviderRateLimits>()
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce(() => holdOpenCode.promise)
      const inFlight = service.refresh()
      await vi.advanceTimersByTimeAsync(0)
      const releaseViewer = service.addUsageViewer()
      holdOpenCode.resolve(okReading('opencode-go', 33))
      await inFlight
      await vi.advanceTimersByTimeAsync(0)
      releaseViewer()
      expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)

      // Disabling Claude while readUsageForRuntimeTarget awaits auth preparation skips the fetcher.
      const prepGate = Promise.withResolvers<{
        envPatch: Record<string, string>
        provenance: string
        configDir: string
      }>()
      service.setClaudeAuthPreparationResolver(() => prepGate.promise)
      vi.mocked(fetchActiveClaudeRateLimits).mockClear()
      const targetRead = service.readUsageForRuntimeTarget(
        { runtime: 'host', wslDistro: null },
        ['claude'],
        () => ({ claude: null })
      )
      await vi.advanceTimersByTimeAsync(0)
      policyState.disabledTuiAgents = ['claude', 'claude-agent-teams']
      service.reconcileProviderUsage()
      prepGate.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
      expect(await targetRead).toEqual({ claude: { accountId: null, reading: null } })
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('blocks enabled-to-configured-only downgrades for OpenCode Go during preparation', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: [],
      statusBarVisible: true,
      statusBarItems: [...DEFAULT_STATUS_BAR_ITEMS]
    }
    const authGate = Promise.withResolvers<{
      envPatch: Record<string, string>
      provenance: string
      configDir: string
    }>()
    service.setClaudeAuthPreparationResolver(() => authGate.promise)
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      async () => ''
    )
    wirePolicy(service, policyState)

    try {
      // Downgrading OpenCode Go from enabled -> configured-only mid-preparation with no saved key skips fetcher.
      const cycle = service.refresh()
      await vi.advanceTimersByTimeAsync(0)
      policyState.disabledTuiAgents = ['opencode', 'opencode2']
      service.reconcileProviderUsage()
      authGate.resolve({ envPatch: {}, provenance: 'system', configDir: '/claude' })
      await cycle
      expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })

  it('keeps Claude usage enabled while claude-agent-teams is enabled and disables it only when both are disabled', async () => {
    const service = new RateLimitService()
    const policyState: PolicyHarnessState = {
      disabledTuiAgents: ['claude'],
      statusBarVisible: false
    }
    wirePolicy(service, policyState)

    try {
      const enabledByTeams = await service.refreshIfStale()
      expect(enabledByTeams.claude?.session?.usedPercent).toBe(11)
      expect(fetchActiveClaudeRateLimits).toHaveBeenCalledTimes(1)

      vi.mocked(fetchActiveClaudeRateLimits).mockClear()
      policyState.disabledTuiAgents = ['claude', 'claude-agent-teams']
      service.reconcileProviderUsage()
      const bothDisabled = await service.refresh()
      expect(bothDisabled.claude?.status).toBe('unavailable')
      expect(fetchActiveClaudeRateLimits).not.toHaveBeenCalled()
    } finally {
      service.stop()
    }
  })
})
