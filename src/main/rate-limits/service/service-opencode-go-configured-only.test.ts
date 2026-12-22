import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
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

describe('OpenCode Go under the configured-only policy', () => {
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

  it('keeps Go windows an explicit refresh confirmed across the next poll', async () => {
    const service = new RateLimitService()
    service.setOpenCodeGoConfigResolver(
      () => ({ sessionCookie: '', workspaceIdOverride: '' }),
      async () => ''
    )
    wirePolicy(service, { disabledTuiAgents: ['opencode', 'opencode2'] })
    try {
      // No Go credential in Orca's settings, so the first poll records the configured-only skip.
      await service.refresh()
      // A Console Go login answers the explicit refresh.
      expect((await service.refreshOpenCodeGo()).opencodeGo?.session?.usedPercent).toBe(33)
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      const release = service.addUsageViewer()
      const state = await service.refreshIfStale()
      release()
      expect(state.opencodeGo?.session?.usedPercent).toBe(33)
    } finally {
      service.stop()
    }
  })
})
