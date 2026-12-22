import {
  CLAUDE_ORG_UUID_REGEX,
  CLAUDE_RESET_GRANT_ID_REGEX,
  CLAUDE_RESET_REQUEST_ID_REGEX,
  getClaudeResetOffers,
  type ClaudeRateLimitResetOutcome
} from '../../../../shared/agent-usage/rate-limits/claude-reset-grants'
import type {
  ClaudeRateLimitResetResult,
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isSameUsageSlot } from '../../../../shared/agent-usage/rate-limits/account-usage-observations'
import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'
import type { ClaudeRuntimeAuthPreparation } from '../../../claude-accounts/runtime-auth/runtime-auth-types'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { readUserClaudeConfigDir } from '../../../claude-accounts/profiles/claude-profile-paths'
import {
  claudeStateFileAsync,
  readClaudeFolderLoginAsync
} from '../../../claude-accounts/sign-in/claude-account-folder'
import {
  readClaudeOAuthCredentials,
  resolveClaudeOAuthCredentialReadOptions
} from './claude-oauth-credentials'
import type { ClaudeUsageAccount } from './claude-oauth-usage-request'

/** Reads the org UUID strictly from the token's own login folder; never falls back to System default. */
export async function resolveClaudeOrganizationUuid(
  auth: ClaudeRuntimeAuthPreparation | undefined
): Promise<string | null> {
  if (!auth || auth.runtime === 'wsl') {
    return null
  }
  const configDir =
    auth.provenance === 'system'
      ? (getClaudeProfileRouter()?.userConfigDir() ?? readUserClaudeConfigDir(process.env))
      : auth.envPatch.CLAUDE_CONFIG_DIR
  if (auth.provenance !== 'system' && !configDir) {
    return null
  }
  const orgUuid =
    (
      await readClaudeFolderLoginAsync(await claudeStateFileAsync(configDir))
    )?.organizationUuid?.trim() ?? null
  return orgUuid && CLAUDE_ORG_UUID_REGEX.test(orgUuid) ? orgUuid : null
}
export async function claimClaudeResetGrant(_args: {
  token: string
  organizationUuid: string
  grantId: string
  requestId: string
  signal?: AbortSignal
  shouldAbortBeforeSend?: () => boolean
  account?: ClaudeUsageAccount
  cliVersion?: string | null
}): Promise<ClaudeRateLimitResetOutcome> {
  return 'failed'
}
export async function executeClaudeResetGrant(args: {
  grantId: string
  requestId: string
  signal: AbortSignal
  isStale: () => boolean
  isStopped: () => boolean
  isChargedAccountActive: () => boolean
  resolveAuthPreparation: () => Promise<ClaudeRuntimeAuthPreparation | undefined> | undefined
  getCurrentReading: () => ProviderRateLimits | null
  getNetworkProxySettings: () => NetworkProxySettings | undefined
  refreshClaude: () => Promise<void>
  invalidateChargedAccountCache: () => void
  getState: () => Promise<RateLimitState>
}): Promise<ClaudeRateLimitResetResult> {
  if (
    !CLAUDE_RESET_GRANT_ID_REGEX.test(args.grantId) ||
    !CLAUDE_RESET_REQUEST_ID_REGEX.test(args.requestId)
  ) {
    throw new Error('Invalid Claude reset request.')
  }
  const auth = args.isStale() ? undefined : await args.resolveAuthPreparation()
  if (args.isStale()) {
    return { outcome: 'staleOffer' }
  }
  if (!auth || auth.runtime === 'wsl' || auth.usageError) {
    return { outcome: 'authError' }
  }
  const staleOffer = (): boolean => {
    const r = args.isStale() ? null : args.getCurrentReading()
    const slot = r?.usageMetadata?.readingAccount ?? r?.usageMetadata?.attemptedAccount
    return !(
      r &&
      r.status !== 'unavailable' &&
      (!slot || !auth.readingAccount || isSameUsageSlot(slot, auth.readingAccount)) &&
      getClaudeResetOffers(r).some((o) => o.grantId === args.grantId)
    )
  }
  const [credentials, organizationUuid] = staleOffer()
    ? [{ token: null }, null]
    : await Promise.all([
        readClaudeOAuthCredentials(resolveClaudeOAuthCredentialReadOptions(auth)),
        resolveClaudeOrganizationUuid(auth)
      ])
  if (staleOffer()) {
    return { outcome: 'staleOffer' }
  }
  if (!credentials.token || !organizationUuid) {
    return { outcome: 'authError' }
  }
  const outcome = await claimClaudeResetGrant({
    token: credentials.token,
    organizationUuid,
    grantId: args.grantId,
    requestId: args.requestId,
    signal: args.signal,
    shouldAbortBeforeSend: staleOffer,
    account: { configDir: auth.configDir, networkProxySettings: args.getNetworkProxySettings() }
  })
  if (outcome === 'staleOffer' || args.isStopped()) {
    return { outcome }
  }
  if (!args.isChargedAccountActive()) {
    if (outcome !== 'rateLimited') {
      args.invalidateChargedAccountCache()
    }
    return { outcome }
  }
  if (outcome !== 'rateLimited') {
    await args.refreshClaude().catch(() => {})
  }
  return { outcome, state: await args.getState() }
}
