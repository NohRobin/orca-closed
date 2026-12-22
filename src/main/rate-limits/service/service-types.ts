import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { ClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import { claudeConfigFolderKey } from '../../../shared/agent-accounts/claude/claude-pane-account-folder'

export type ClaudeAuthPreparationResolver = (
  target?: ClaudeAccountSelectionTarget
) => Promise<ClaudeRuntimeAuthPreparation>

export type OpenCodeGoRateLimitConfig = {
  sessionCookie: string
  workspaceIdOverride: string
}

export type OpenCodeGoResolvedConfig = OpenCodeGoRateLimitConfig & {
  /** Explicit Orca override; empty means fall back to OpenCode's own store and env. */
  apiKey: string
  /** Set when the saved override exists but cannot be decrypted. */
  apiKeyError: string | null
  /** Set when the saved override exists but a transient read failure skipped it this cycle. */
  apiKeyReadSkipped: boolean
}

export type ClaudeOAuthUsageEnabledResolver = () => boolean
export type GatedUsageProvider = ProviderRateLimits['provider']
export type ProviderUsagePolicy = 'enabled' | 'configured-only' | 'disabled'
export type ProviderUsagePolicyContext = {
  hasPairedViewer: boolean
  nativeChatPreview?: boolean
}
export type ProviderUsagePolicyResolver = (
  provider: GatedUsageProvider,
  context: ProviderUsagePolicyContext
) => ProviderUsagePolicy
export type ActiveRateLimitProvider = ProviderRateLimits['provider']
export type ActiveProviderState = {
  provider: ActiveRateLimitProvider
  limits: ProviderRateLimits | null
}
export type ActiveWindowRefreshPlan =
  | { kind: 'none' }
  | { kind: 'full' }
  | { kind: 'providers'; providers: ActiveRateLimitProvider[] }

// Informational Claude quota has a tight endpoint budget; prefer recent snapshots to 429s.
export const DEFAULT_POLL_MS = 15 * 60 * 1000
export const MIN_POLL_MS = 30 * 1000 // Bound renderer input to avoid tight polling loops.
export const MAX_POLL_MS = 2_147_483_647 // Max safe setInterval delay before Node clamps back to 1ms.
export const MIN_REFETCH_MS = 5 * 60 * 1000
export const ACTIVE_FAILURE_REFETCH_MS = MIN_POLL_MS
// Back off persistent failures up to poll cadence instead of repeatedly hitting the 30s floor.
export const MAX_ACTIVE_FAILURE_REFETCH_MS = DEFAULT_POLL_MS
export const MAX_ACTIVE_FAILURE_STREAK = 8
// Dedicated cycles retry only the failing provider; other providers need fetchAll.
export const INDIVIDUALLY_REFRESHABLE_PROVIDERS: ReadonlySet<ActiveRateLimitProvider> = new Set([
  'claude'
])
export const STALE_THRESHOLD_MS = 30 * 60 * 1000
// 429 Retry-After and an idle Claude login's lapsed token outlast generic expiry; keep informational quota visible.
export const LONG_STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000
// Deduplicate identical per-turn live posts to avoid renderer push floods.
export const LIVE_CLAUDE_INGEST_DEDUPE_MS = 30 * 1000
export const INACTIVE_FETCH_DEBOUNCE_MS = 60 * 1000
export const DEFERRED_STARTUP_ACTIVE_REFRESH_MS = 1000

// Derive inactive-account arrays from provider caches on demand.
export type InternalRateLimitState = {
  claude: ProviderRateLimits | null
  opencodeGo: ProviderRateLimits | null
}

export function normalizePollingInterval(ms: number): number {
  if (!Number.isFinite(ms)) {
    return DEFAULT_POLL_MS
  }
  return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, ms))
}

export function isSystemDefaultClaudeAuth(
  authPreparation: ClaudeRuntimeAuthPreparation | undefined
): boolean {
  // Missing auth is System Default; its refresh must not launch Claude auth flows.
  if (!authPreparation) {
    return true
  }
  const provenance = authPreparation?.provenance
  return provenance === 'system' || Boolean(provenance?.endsWith(':system'))
}

export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function normalizeClaudeConfigDir(dir: string | null | undefined): string | null {
  const trimmed = dir?.trim()
  if (!trimmed) {
    return null
  }
  return claudeConfigFolderKey(trimmed) || null
}

export function resolveProviderRefreshScope(args: {
  provider: ActiveRateLimitProvider
  limits: ProviderRateLimits | null
  now: number
  checkedAt: number | null
  skipAutomated: boolean
  retryAfterActive: boolean
  failureRetryDue: boolean
}): 'none' | 'provider' | 'full' {
  const { provider, limits, now } = args
  const scope = 'full'
  if (!limits || limits.status === 'idle' || limits.status === 'fetching') {
    return scope
  }
  if (limits.status === 'ok' || limits.status === 'unavailable') {
    if (args.skipAutomated) {
      return 'none'
    }
    return args.checkedAt === null || now < args.checkedAt || now - args.checkedAt >= MIN_REFETCH_MS
      ? scope
      : 'none'
  }
  if (limits.status === 'error' && !args.retryAfterActive && args.failureRetryDue) {
    return INDIVIDUALLY_REFRESHABLE_PROVIDERS.has(provider) ? 'provider' : 'full'
  }
  return 'none'
}
