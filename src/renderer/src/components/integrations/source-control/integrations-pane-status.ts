import type { PreflightStatus } from '../../../../../preload/api/preflight/preflight-api'

export type GiteaStatus =
  | 'checking'
  | 'configured'
  | 'not-configured'
  | 'not-authenticated'
  | 'unreachable'
export type PreflightRefreshProvider = 'gitea'

export type PreflightIntegrationStatuses = {
  giteaStatus: GiteaStatus
  giteaAccount: string | null
  giteaBaseUrl: string | null
  giteaBaseUrlFromEnv: boolean
  giteaTokenConfigured: boolean
}

type GiteaPreflightStatus = {
  configured: boolean
  authenticated: boolean
  account: string | null
  baseUrl: string | null
  baseUrlFromEnv?: boolean
  tokenConfigured: boolean
  unreachable?: boolean
}

export function giteaStatusFromPreflight(status: GiteaPreflightStatus | undefined): GiteaStatus {
  if (status?.unreachable) {
    return 'unreachable'
  }
  if (!status?.configured) {
    return 'not-configured'
  }
  if (status.tokenConfigured && !status.authenticated) {
    return 'not-authenticated'
  }
  return 'configured'
}

function maybeChecking<T extends string>(
  provider: PreflightRefreshProvider,
  refreshingProviders: ReadonlySet<PreflightRefreshProvider>,
  status: T
): T | 'checking' {
  return refreshingProviders.has(provider) ? 'checking' : status
}

export function getPreflightIntegrationStatuses(
  preflightStatus: PreflightStatus | null,
  refreshingProviders: ReadonlySet<PreflightRefreshProvider>
): PreflightIntegrationStatuses {
  if (!preflightStatus) {
    return {
      giteaStatus: 'checking',
      giteaAccount: null,
      giteaBaseUrl: null,
      giteaBaseUrlFromEnv: false,
      giteaTokenConfigured: false
    }
  }

  const gitea = preflightStatus.gitea
  return {
    giteaStatus: maybeChecking('gitea', refreshingProviders, giteaStatusFromPreflight(gitea)),
    giteaAccount: gitea?.account ?? null,
    giteaBaseUrl: gitea?.baseUrl ?? null,
    giteaBaseUrlFromEnv: gitea?.baseUrlFromEnv === true,
    giteaTokenConfigured: gitea?.tokenConfigured ?? false
  }
}
