import type { StateCreator } from 'zustand'
import type {
  ClaudeRateLimitResetOutcome,
  ProviderRateLimits,
  RateLimitRuntimeTarget,
  RateLimitState,
  RuntimeTargetUsageProvider,
  UseClaudeResetGrantRequest
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { AppState } from '../../types'

export type RateLimitSlice = {
  rateLimits: RateLimitState
  fetchRateLimits: () => Promise<void>
  refreshRateLimits: (displayedAccounts?: readonly RuntimeTargetUsageProvider[]) => Promise<void>
  refreshProviderUsage: (provider: ProviderRateLimits['provider']) => Promise<void>
  refreshOpenCodeGoRateLimits: () => Promise<void>
  refreshClaudeRateLimitsForTarget: (target: RateLimitRuntimeTarget) => Promise<void>
  redeemClaudeResetGrant: (
    request: UseClaudeResetGrantRequest
  ) => Promise<ClaudeRateLimitResetOutcome>
  fetchInactiveClaudeAccountUsage: (nativeChatPreview?: boolean, force?: boolean) => Promise<void>
  setRateLimitsFromPush: (state: RateLimitState) => void
}

export const createRateLimitSlice: StateCreator<AppState, [], [], RateLimitSlice> = (set, get) => ({
  rateLimits: createEmptyRateLimitState(),

  fetchRateLimits: async () => {
    try {
      const state = await window.api.rateLimits.get()
      set({ rateLimits: state })
    } catch (error) {
      console.error('Failed to fetch rate limits:', error)
    }
  },

  refreshRateLimits: async (displayedAccounts) => {
    try {
      const state = await window.api.rateLimits.refresh(displayedAccounts)
      set({ rateLimits: state })
    } catch (error) {
      console.error('Failed to refresh rate limits:', error)
    }
  },

  refreshProviderUsage: async (provider) => {
    const state = get()
    const actions: Partial<Record<ProviderRateLimits['provider'], () => Promise<void>>> = {
      claude: async () => {
        await Promise.all([
          state.refreshClaudeRateLimitsForTarget(state.rateLimits.claudeTarget),
          state.fetchInactiveClaudeAccountUsage(false, true)
        ])
      },
      'opencode-go': state.refreshOpenCodeGoRateLimits
    }
    await actions[provider]?.()
  },

  refreshOpenCodeGoRateLimits: async () => {
    try {
      const state = await window.api.rateLimits.refreshOpenCodeGo()
      set({ rateLimits: state })
    } catch (error) {
      console.error('Failed to refresh OpenCode Go usage:', error)
    }
  },

  refreshClaudeRateLimitsForTarget: async (target) => {
    const current = get().rateLimits
    const targetChanged =
      current.claudeTarget.runtime !== target.runtime ||
      current.claudeTarget.wslDistro !== target.wslDistro
    set({
      rateLimits: {
        ...current,
        claudeTarget: target,
        claude:
          current.claude && !targetChanged
            ? { ...current.claude, status: 'fetching' }
            : {
                provider: 'claude',
                session: null,
                weekly: null,
                updatedAt: 0,
                error: null,
                status: 'fetching'
              }
      }
    })
    try {
      const state = await window.api.rateLimits.refreshClaudeForTarget(target)
      set({ rateLimits: state })
    } catch (error) {
      console.error('Failed to refresh Claude usage for runtime:', error)
    }
  },

  redeemClaudeResetGrant: async (request) => {
    try {
      const result = await window.api.rateLimits.useClaudeResetGrant(request)
      if (result.state) {
        set({ rateLimits: result.state })
      }
      return result.outcome
    } catch (error) {
      console.error('Failed to use Claude rate-limit reset:', error)
      throw error
    }
  },

  fetchInactiveClaudeAccountUsage: async (nativeChatPreview, force) => {
    try {
      await window.api.rateLimits.fetchInactiveClaudeAccounts(nativeChatPreview, force)
    } catch (error) {
      console.error('Failed to fetch inactive Claude account usage:', error)
    }
  },

  setRateLimitsFromPush: (state) => {
    set({ rateLimits: state })
  }
})
