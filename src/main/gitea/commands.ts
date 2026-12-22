import type { GiteaRequest } from '../../shared/rpc-contract/source-control/gitea-params'
import { cancelUnreadResponseBody } from '../lib/unread-response-body'
import { mainSessionFetch } from '../network/main-session-fetch'
import { getGiteaAuthConfig, giteaAuthHeadersForBaseUrl } from './auth-config'
import {
  deriveGiteaCommitStatus,
  type RawGiteaCombinedStatus,
  type RawGiteaPullRequest
} from './pull-request-mappers'

export async function runGiteaRequest(params: GiteaRequest): Promise<unknown> {
  const config = getGiteaAuthConfig()
  if (!config.apiBaseUrl) {
    throw new Error(
      'Set the Gitea server URL in Orca Settings or ORCA_GITEA_API_BASE_URL on the runtime host.'
    )
  }
  const root = `${config.apiBaseUrl}/repos/${params.repo}`
  const auth = giteaAuthHeadersForBaseUrl(config.apiBaseUrl, config)
  async function request<T>(path: string, payload?: object): Promise<T> {
    if (payload && !auth.Authorization) {
      throw new Error('Set ORCA_GITEA_TOKEN on the runtime host to write to Gitea.')
    }
    const response = await mainSessionFetch(root + path, {
      method: payload ? 'POST' : 'GET',
      headers: {
        Accept: 'application/json',
        ...auth,
        ...(payload && { 'Content-Type': 'application/json' })
      },
      body: payload ? JSON.stringify(payload) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    })
    if (!response.ok) {
      await cancelUnreadResponseBody(response)
      throw new Error(`Gitea ${params.operation} failed: HTTP ${response.status}`)
    }
    return response.json()
  }

  async function checks(sha: string | null | undefined) {
    if (!sha || !/^[a-f0-9]{7,64}$/i.test(sha)) {
      throw new Error('Gitea did not return a valid PR head SHA.')
    }
    const result = await request<RawGiteaCombinedStatus>(`/commits/${sha}/status`)
    return { ...result, sha, status: deriveGiteaCommitStatus(result) }
  }

  switch (params.operation) {
    case 'pr list':
    case 'issue list': {
      const query = new URLSearchParams({
        state: params.state,
        page: String(params.page),
        limit: String(params.limit)
      })
      if (params.operation === 'issue list') {
        query.set('type', 'issues')
        return request(`/issues?${query}`)
      }
      return request(`/pulls?${query}`)
    }
    case 'pr view':
      return request(`/pulls/${params.number}`)
    case 'issue view':
      return request(`/issues/${params.number}`)
    case 'pr create': {
      const { head, base, title, body } = params
      return request('/pulls', { head, base, title, body })
    }
    case 'pr comment':
    case 'issue comment':
      return request(`/issues/${params.number}/comments`, { body: params.body })
    case 'pr checks': {
      const pr = await request<RawGiteaPullRequest>(`/pulls/${params.number}`)
      return checks(pr.head?.sha)
    }
    case 'status':
      return checks(params.sha)
  }
}
