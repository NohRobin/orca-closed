import { createHash } from 'node:crypto'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { OpenCodeGoApiKeyResolution } from '../providers/opencode-go/opencode-go-api-key-source'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import type {
  GatedUsageProvider,
  InternalRateLimitState,
  OpenCodeGoResolvedConfig
} from './service-types'

export const EMPTY_OPENCODE_GO_CONFIG: OpenCodeGoResolvedConfig = {
  sessionCookie: '',
  workspaceIdOverride: '',
  apiKey: '',
  apiKeyError: null,
  apiKeyReadSkipped: false
}

/** Hash credentials so config changes discard stale readings without retaining raw keys. */
export function hashOpenCodeGoConfig(config: OpenCodeGoResolvedConfig): string {
  const apiKeyFingerprint = config.apiKey
    ? createHash('sha256').update(config.apiKey).digest('hex')
    : ''
  return `${config.sessionCookie}|${config.workspaceIdOverride}|${apiKeyFingerprint}|${config.apiKeyError ?? ''}`
}

export type StartFullCycleProviderFetchesArgs = {
  force?: boolean
  previousState: InternalRateLimitState
  cycleSignal: AbortSignal
  providerSignals: Record<GatedUsageProvider, AbortSignal>
  claudeFetchSignal: AbortSignal
  networkProxySettings: NetworkProxySettings | undefined
  claudeDisabled: boolean
  claudeFetchGated: boolean
  claudeAuthPreparation: ClaudeRuntimeAuthPreparation | undefined
  allowClaudePtyFallback: boolean
  allowClaudeUsagePanelSupplement: boolean
  opencodeSkipped: boolean
  openCodeGoApiKey: string
  openCodeGoCookie: string
  openCodeGoWorkspaceIdOverride: string
  onOpenCodeGoApiKeyResolved: (resolution: OpenCodeGoApiKeyResolution) => void
}

export type StartedFullCycleProviderFetches = {
  resultsPromise: Promise<
    [PromiseSettledResult<ProviderRateLimits>, PromiseSettledResult<ProviderRateLimits>]
  >
}

/** Starts the provider fetches for a full cycle while respecting disabled and gated slots. */
export function startFullCycleProviderFetches(
  args: StartFullCycleProviderFetchesArgs
): StartedFullCycleProviderFetches {
  const { previousState, cycleSignal, providerSignals } = args
  // Bind each provider's pre-captured cycle signal before dynamic imports so mid-import disables abort.
  const opencodeSignal = AbortSignal.any([cycleSignal, providerSignals['opencode-go']])

  const resultsPromise = Promise.allSettled([
    args.claudeFetchGated
      ? Promise.resolve(
          args.claudeDisabled
            ? providerDisabledUsageSnapshot('claude')
            : // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: gated slot preserves prior reading without applying it.
              (previousState.claude as ProviderRateLimits)
        )
      : import('../providers/claude/claude-active-usage-fetch').then(
          ({ fetchActiveClaudeRateLimits }) =>
            args.claudeFetchSignal.aborted
              ? providerDisabledUsageSnapshot('claude')
              : fetchActiveClaudeRateLimits({
                  authPreparation: args.claudeAuthPreparation,
                  allowPtyFallback: args.allowClaudePtyFallback,
                  allowUsagePanelSupplement: args.allowClaudeUsagePanelSupplement,
                  networkProxySettings: args.networkProxySettings,
                  signal: args.claudeFetchSignal
                })
        ),
    args.opencodeSkipped
      ? Promise.resolve(providerDisabledUsageSnapshot('opencode-go'))
      : import('../providers/opencode-go/opencode-go-usage-source-selection').then(
          ({ fetchOpenCodeGoUsage }) =>
            opencodeSignal.aborted
              ? providerDisabledUsageSnapshot('opencode-go')
              : fetchOpenCodeGoUsage({
                  settingsApiKey: args.openCodeGoApiKey,
                  onApiKeyResolved: args.onOpenCodeGoApiKeyResolved,
                  cookie: args.openCodeGoCookie,
                  force: args.force,
                  workspaceIdOverride: args.openCodeGoWorkspaceIdOverride || undefined,
                  networkProxySettings: args.networkProxySettings,
                  signal: opencodeSignal
                })
        )
  ])

  return { resultsPromise }
}
