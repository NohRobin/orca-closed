import { GiteaHttpError, requestJsonAtBase } from './api-request'
import { getGiteaAuthConfig } from './auth-config'

export type GiteaAuthStatus = {
  configured: boolean
  authenticated: boolean
  account: string | null
  baseUrl: string | null
  baseUrlFromEnv?: boolean
  tokenConfigured: boolean
  /** No Gitea answered at `baseUrl`, so nothing is known about the token. */
  unreachable?: boolean
}

async function askGitea<T>(
  baseUrl: string,
  path: string
): Promise<{ answer: T | null; unreachable: boolean }> {
  try {
    const answer = await requestJsonAtBase<T>(baseUrl, path, { timeoutMs: 4000 }, true)
    return { answer, unreachable: false }
  } catch (error) {
    const refused = error instanceof GiteaHttpError && [401, 403].includes(error.status)
    return { answer: null, unreachable: !refused }
  }
}

export async function getGiteaAuthStatus(): Promise<GiteaAuthStatus> {
  const config = getGiteaAuthConfig()
  const tokenConfigured = config.token !== null
  const baseUrlFromEnv = config.apiBaseUrlFromEnv === true
  if (!config.apiBaseUrl) {
    return {
      configured: false,
      authenticated: false,
      account: null,
      baseUrl: null,
      baseUrlFromEnv,
      tokenConfigured
    }
  }

  if (!tokenConfigured) {
    const { answer: version, unreachable } = await askGitea<{ version?: string }>(
      config.apiBaseUrl,
      '/version'
    )
    return {
      configured: version !== null,
      authenticated: false,
      account: null,
      baseUrl: config.apiBaseUrl,
      baseUrlFromEnv,
      tokenConfigured,
      ...(unreachable && { unreachable })
    }
  }

  const { answer: user, unreachable } = await askGitea<{
    login?: string | null
    username?: string | null
    full_name?: string | null
  }>(config.apiBaseUrl, '/user')
  return {
    configured: true,
    authenticated: user !== null,
    account: user?.login ?? user?.username ?? user?.full_name ?? null,
    baseUrl: config.apiBaseUrl,
    baseUrlFromEnv,
    tokenConfigured,
    ...(unreachable && { unreachable })
  }
}
