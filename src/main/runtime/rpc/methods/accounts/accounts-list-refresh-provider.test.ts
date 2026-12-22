import { beforeEach, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { resolveProviderUsagePolicy } from '../../../../providers/accounts/provider-usage-policy'
import { fetchOpenCodeGoUsage } from '../../../../rate-limits/providers/opencode-go/opencode-go-usage-source-selection'
import { RateLimitService } from '../../../../rate-limits/service/rate-limit-service'
import { eraseRpcMethods, type RpcContext } from '../../core'
import { ACCOUNT_METHODS } from './accounts'

const FIXED_NOW_MS = 1_700_000_000_000

const okReading = (
  provider: ProviderRateLimits['provider'],
  usedPercent: number
): ProviderRateLimits => ({
  provider,
  session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: null,
  updatedAt: FIXED_NOW_MS,
  error: null,
  status: 'ok'
})

vi.mock('../../../../rate-limits/providers/opencode-go/opencode-go-usage-source-selection', () => ({
  fetchOpenCodeGoUsage: vi.fn()
}))

const listMethod = eraseRpcMethods(ACCOUNT_METHODS).find(
  (method) => method.name === 'accounts.list'
)!

beforeEach(() => {
  vi.mocked(fetchOpenCodeGoUsage).mockReset().mockResolvedValue(okReading('opencode-go', 33))
})

it('routes accounts.list refreshProvider to single-provider explicit refreshes while global refresh skips disabled+hidden providers', async () => {
  const rateLimits = new RateLimitService()
  rateLimits.setOpenCodeGoConfigResolver(
    () => ({ sessionCookie: '', workspaceIdOverride: '' }),
    async () => ''
  )
  rateLimits.setProviderUsagePolicyResolver((provider, context) =>
    resolveProviderUsagePolicy(
      provider,
      {
        disabledTuiAgents: ['claude', 'claude-agent-teams', 'opencode', 'opencode2'],
        claudeManagedAccounts: []
      },
      { statusBarVisible: false, statusBarItems: [] },
      context
    )
  )

  const refreshAccountsForMobile = vi.fn(async () => {
    await rateLimits.refresh()
  })
  const context: RpcContext = {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: accounts.list only touches getUsageRateLimits, refreshAccountsForMobile, and getAccountsSnapshot on runtime.
    runtime: {
      getUsageRateLimits: () => rateLimits,
      refreshAccountsForMobile,
      getAccountsSnapshot: async () => ({ rateLimits: await rateLimits.getState() })
    } as unknown as RpcContext['runtime'],
    caller: { kind: 'local-cli' }
  }

  if ('stream' in listMethod) {
    throw new Error('accounts.list streams')
  }

  try {
    await listMethod.handler(listMethod.params!.parse({ refreshUsage: true }), context)
    expect(refreshAccountsForMobile).toHaveBeenCalledTimes(1)
    expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

    await listMethod.handler(
      listMethod.params!.parse({ refreshUsage: true, refreshProvider: 'opencode-go' }),
      context
    )

    expect(refreshAccountsForMobile).toHaveBeenCalledTimes(1)
    expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)

    const refreshClaudeSpy = vi
      .spyOn(rateLimits, 'refreshClaudeForTarget')
      .mockResolvedValue(await rateLimits.getState())
    const fetchInactiveClaudeSpy = vi
      .spyOn(rateLimits, 'fetchInactiveClaudeAccountsOnOpen')
      .mockResolvedValue()

    await listMethod.handler(
      listMethod.params!.parse({ refreshUsage: true, refreshProvider: 'claude' }),
      context
    )
    expect(refreshAccountsForMobile).toHaveBeenCalledTimes(1)
    expect(refreshClaudeSpy).toHaveBeenCalledTimes(1)
    expect(fetchInactiveClaudeSpy).toHaveBeenCalledWith(false, true)
  } finally {
    rateLimits.stop()
  }
})
