import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'
import { ClaudeUsageRequestError } from './claude-oauth-usage-error'

export type ClaudeUsageAccount = {
  configDir: string
  networkProxySettings?: NetworkProxySettings
}

type ClaudeOAuthRequestOptions = {
  method?: 'GET' | 'POST'
  body?: string
  timeoutMs?: number
  userAgent?: string
  shouldAbortBeforeSend?: () => boolean
  onBeforeDispatch?: () => void
}

export async function requestClaudeOAuthEndpoint(
  _url: string,
  _token: string,
  _options: ClaudeOAuthRequestOptions,
  _signal: AbortSignal | undefined,
  _account: ClaudeUsageAccount | undefined
): Promise<Response> {
  throw new ClaudeUsageRequestError(
    new Error('External Claude OAuth usage polling is disabled in this build.')
  )
}

export async function fetchClaudeOAuthUsage(
  _token: string,
  _signal?: AbortSignal,
  _account?: ClaudeUsageAccount
): Promise<ProviderRateLimits> {
  return {
    provider: 'claude',
    session: null,
    weekly: null,
    fableWeekly: null,
    monthly: null,
    extraUsage: null,
    updatedAt: Date.now(),
    error: null,
    status: 'unavailable'
  }
}
