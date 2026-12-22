import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export function normalizeCookieInput(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    return trimmed
  }
  if (trimmed.includes(';') || /^(?:auth|__Host-auth|__Host-console_session)=/i.test(trimmed)) {
    return trimmed
  }
  if (trimmed.startsWith('Fe26.2**') || /^[a-zA-Z0-9.\-_]+$/.test(trimmed)) {
    return `auth=${trimmed}`
  }
  return trimmed
}

export async function fetchOpenCodeGoRateLimits(
  _cookie: string,
  _workspaceIdOverride?: string,
  _networkProxySettings?: NetworkProxySettings,
  _signal?: AbortSignal
): Promise<ProviderRateLimits> {
  return {
    provider: 'opencode-go',
    session: null,
    weekly: null,
    monthly: null,
    extraUsage: null,
    updatedAt: Date.now(),
    error: null,
    status: 'unavailable'
  }
}
