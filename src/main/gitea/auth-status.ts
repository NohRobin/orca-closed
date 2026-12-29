import { GiteaHttpError, requestJsonAtBase } from './api-request'
import { getGiteaAuthConfig } from './auth-config'

export type GiteaAuthFailure = 'unauthorized' | 'forbidden'

export type GiteaAuthStatus = {
  configured: boolean
  authenticated: boolean
  account: string | null
  baseUrl: string | null
  baseUrlFromEnv?: boolean
  tokenConfigured: boolean
  /** No Gitea answered at `baseUrl`, so nothing is known about the token. */
  unreachable?: boolean
  /** Splits 401 (bad/missing token) from 403 (insufficient token permissions). */
  authFailure?: GiteaAuthFailure
}

async function askGitea<T>(
  baseUrl: string,
  path: string
): Promise<{ answer: T | null; unreachable: boolean; authFailure?: GiteaAuthFailure }> {
  try {
    const answer = await requestJsonAtBase<T>(baseUrl, path, { timeoutMs: 4000 }, true)
    return { answer, unreachable: false }
  } catch (error) {
    if (error instanceof GiteaHttpError && error.status === 401) {
      return { answer: null, unreachable: false, authFailure: 'unauthorized' }
    }
    if (error instanceof GiteaHttpError && error.status === 403) {
      return { answer: null, unreachable: false, authFailure: 'forbidden' }
    }
    return { answer: null, unreachable: true }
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

  const {
    answer: user,
    unreachable,
    authFailure
  } = await askGitea<{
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
    ...(unreachable && { unreachable }),
    ...(authFailure && { authFailure })
  }
}
