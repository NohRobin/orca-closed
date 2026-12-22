import { getClaudeAgentViewService } from '../../claude/agent-view/agent-view-service'
import type { Store } from '../../persistence/loading-store/store'
import { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { UsageReadingsStore } from '../../rate-limits/readings/usage-readings-store'
import { ClaudeRuntimeAuthService } from '../../claude-accounts/runtime-auth-service'
import { ClaudeAccountService } from '../../claude-accounts/service'
import { getInitialClaudeRateLimitTarget } from '../../rate-limits/providers/claude/claude-rate-limit-target'
import { createAccountRuntimeTargetSettingsSync } from '../../rate-limits/service/account-runtime-target-sync'
import { normalizeClaudeRuntimeSelection } from '../../claude-accounts/selection/runtime-selection'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../shared/agent-accounts/host-system-default-usage'
import type { ClaudeStatusLineRateLimits } from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  installStatusBarUsagePolicySync,
  type ProviderAccountStatusBarVisibilitySource
} from './status-bar-usage-policy-sync'
import { providerLiveUsageAccounts } from './provider-live-usage-accounts'

export { installStatusBarUsagePolicySync, type ProviderAccountStatusBarVisibilitySource }

export type ProviderAccountServices = {
  rateLimits: RateLimitService
  claudeRuntimeAuth: ClaudeRuntimeAuthService
  claudeAccounts: ClaudeAccountService
}

export function createProviderAccountServices(
  store: Store,
  options: {
    setClaudeStatusLineListener: (listener: (event: ClaudeStatusLineRateLimits) => void) => void
    statusBarVisibility?: ProviderAccountStatusBarVisibilitySource
    readingsFilePath?: string
  }
): ProviderAccountServices {
  const agentView = getClaudeAgentViewService()
  void agentView.reconcile(store.getSettings())
  const rateLimits = new RateLimitService()
  if (options.readingsFilePath) {
    rateLimits.setReadingsStore(new UsageReadingsStore(options.readingsFilePath))
  }
  const accountSwitchingEnabled = () => true
  rateLimits.setLiveUsageAccountResolver(providerLiveUsageAccounts(() => store.getSettings()))
  rateLimits.setAccountUsageDeltasEnabled(accountSwitchingEnabled)
  const claudeRuntimeAuth = new ClaudeRuntimeAuthService(store)
  const claudeAccounts = new ClaudeAccountService(store, rateLimits, claudeRuntimeAuth)
  // Chats' agents (a bot's too) keep the account they launched with: idle ones restart on the new one.
  claudeAccounts.onSelectionApplied((committed) => {
    void import('../../native-chat/agent-session-wire/host/structured-agent-session-account-switch')
      .then(({ releaseIdleChatsOnOtherAccount }) =>
        releaseIdleChatsOnOtherAccount(getStructuredAgentSessionHost(), 'claude', committed)
      )
      .catch((error: unknown) => {
        console.warn('[accounts] Failed to release idle chats after Claude account switch:', error)
      })
  })
  rateLimits.setClaudeFetchTarget(getInitialClaudeRateLimitTarget(store.getSettings()))
  const syncAccountRuntimeTargets = createAccountRuntimeTargetSettingsSync(
    rateLimits,
    store.getSettings()
  )
  store.onSettingsChanged((updates, settings) => {
    void agentView.reconcile(settings)
    if ('disabledTuiAgents' in updates || 'claudeManagedAccounts' in updates) {
      rateLimits.reconcileProviderUsage()
    }
    if (updates.claudeOAuthUsageEnabled === false) {
      rateLimits.discardClaudeOAuthUsage()
    } else if (updates.claudeOAuthUsageEnabled === true) {
      void rateLimits
        .getState()
        .then((state) => rateLimits.refreshClaudeForTarget(state.claudeTarget))
        .catch((error: unknown) => {
          console.warn(
            '[rate-limits] Failed to refresh Claude usage after enabling polling:',
            error
          )
        })
    }
    // Auto runtime selection remains live as provider settings change.
    void syncAccountRuntimeTargets(updates, settings).catch((error) =>
      console.warn('[rate-limits] Failed to apply account runtime target:', error)
    )
    if ('opencodeSessionCookie' in updates || 'opencodeWorkspaceId' in updates) {
      rateLimits.invalidateOpenCodeGoCredentialState()
      void rateLimits.refresh().catch((error: unknown) => {
        console.warn(
          '[rate-limits] Failed to refresh OpenCode Go usage after a settings change:',
          error
        )
      })
    }
  })
  rateLimits.setClaudeAuthPreparationResolver((target) =>
    claudeRuntimeAuth.prepareForRateLimitFetch(target)
  )
  rateLimits.setSelectedHostClaudeAccountIdResolver(() => {
    const settings = store.getSettings()
    return (
      settings.activeClaudeManagedAccountIdsByRuntime?.host ??
      settings.activeClaudeManagedAccountId ??
      null
    )
  })
  // Live statusLine usage avoids OAuth endpoint polling and its 429s.
  options.setClaudeStatusLineListener((event) => {
    rateLimits.ingestLiveClaudeRateLimits(event)
  })
  rateLimits.setOpenCodeGoConfigResolver(
    () => {
      const settings = store.getSettings()
      return {
        sessionCookie: settings.opencodeSessionCookie,
        workspaceIdOverride: settings.opencodeWorkspaceId
      }
    },
    async () =>
      (await import('../../opencode/accounts/opencode-go-api-key-store')).readOpenCodeGoApiKey()
  )
  rateLimits.setClaudeOAuthUsageEnabledResolver(() => store.getSettings().claudeOAuthUsageEnabled)
  installStatusBarUsagePolicySync(store, rateLimits, options.statusBarVisibility)
  rateLimits.setNetworkProxySettingsResolver(() => store.getSettings())
  rateLimits.setInactiveClaudeAccountsResolver(() => {
    const settings = store.getSettings()
    const selection = normalizeClaudeRuntimeSelection(settings)
    const activeIds = new Set([selection.host, ...Object.values(selection.wsl)].filter(Boolean))
    const inactive = settings.claudeManagedAccounts
      .filter((account) => !activeIds.has(account.id))
      .map((account) => ({
        id: account.id,
        managedAuthRuntime: account.managedAuthRuntime,
        wslDistro: account.wslDistro,
        wslLinuxAuthPath: account.wslLinuxAuthPath
      }))
    // System default has no saved id, so it is read under its own key while a saved host account is selected.
    return selection.host ? [...inactive, { id: HOST_SYSTEM_DEFAULT_USAGE_IDS.claude }] : inactive
  })
  // Every host runs the poll timer; ticks fetch only while a window or remote reader watches.
  rateLimits.start({ fetchImmediately: false })
  return { rateLimits, claudeRuntimeAuth, claudeAccounts }
}
