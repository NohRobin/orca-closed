import type { GiteaRequest } from '../../shared/rpc-contract/source-control/gitea-params'
import { cancelUnreadResponseBody } from '../lib/unread-response-body'
import { mainSessionFetch } from '../network/main-session-fetch'
import { getGiteaAuthConfig, giteaAuthHeadersForBaseUrl } from './auth-config'
import {
  deriveGiteaCommitStatus,
  type RawGiteaCombinedStatus,
  type RawGiteaPullRequest
} from './pull-request-mappers'

const FAILURE_BY_STATUS: Record<number, string> = {
  401: '토큰을 확인하지 못했습니다. Orca를 실행한 환경의 ORCA_GITEA_TOKEN을 확인하세요.',
  403: '토큰에 이 작업을 할 권한이 없습니다.',
  404: '저장소나 번호, 브랜치를 찾지 못했습니다. 이름이 맞는지, 볼 권한이 있는지 확인하세요.',
  422: 'Gitea가 입력한 값을 받지 않았습니다. 브랜치 이름과 제목을 확인하세요.'
}

function statusFailure({ operation }: GiteaRequest, status: number): Error {
  const reason =
    status === 409 && operation === 'pr create'
      ? '이 브랜치로 연 PR이 이미 있습니다. gitea pr list로 확인하세요.'
      : status >= 500
        ? 'Gitea 서버에서 오류가 났습니다. 잠시 뒤 다시 시도하세요.'
        : (FAILURE_BY_STATUS[status] ?? 'Gitea가 요청을 거절했습니다.')
  return new Error(`${reason} (${operation}, HTTP ${status})`)
}

function connectionFailure(baseUrl: string, writes: boolean, cause: unknown): Error {
  const { host } = new URL(baseUrl)
  if (cause instanceof Error && cause.name === 'TimeoutError') {
    return new Error(
      `Gitea 서버(${host})가 10초 안에 답하지 않았습니다.${
        writes ? ' 요청이 처리됐을 수 있으니 다시 보내기 전에 확인하세요.' : ''
      }`,
      { cause }
    )
  }
  const detail = cause instanceof Error ? cause.message : String(cause)
  return new Error(
    `Gitea 서버(${host})에 연결하지 못했습니다. 서버가 켜져 있는지, 설정한 주소가 맞는지 확인하세요. (${detail})`,
    { cause }
  )
}

export async function runGiteaRequest(params: GiteaRequest): Promise<unknown> {
  const config = getGiteaAuthConfig()
  if (!config.apiBaseUrl) {
    throw new Error(
      'Gitea 서버 주소가 없습니다. Orca 설정의 연동에서 입력하거나, Orca를 실행한 환경에 ORCA_GITEA_API_BASE_URL을 설정하세요.'
    )
  }
  const { apiBaseUrl } = config
  const root = `${apiBaseUrl}/repos/${params.repo}`
  const auth = giteaAuthHeadersForBaseUrl(apiBaseUrl, config)
  async function request<T>(path: string, payload?: object): Promise<T> {
    if (payload && !auth.Authorization) {
      throw new Error('Gitea에 쓰려면 Orca를 실행한 환경에 ORCA_GITEA_TOKEN을 설정하세요.')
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
    }).catch((error: unknown) => {
      throw connectionFailure(apiBaseUrl, payload !== undefined, error)
    })
    if (!response.ok) {
      await cancelUnreadResponseBody(response)
      throw statusFailure(params, response.status)
    }
    return response.json().catch((cause: unknown) => {
      throw new Error('Gitea의 답을 읽지 못했습니다. 설정한 주소가 Gitea 주소인지 확인하세요.', {
        cause
      })
    })
  }

  async function checks(sha: string | null | undefined) {
    if (!sha || !/^[a-f0-9]{7,64}$/i.test(sha)) {
      throw new Error('Gitea가 PR의 마지막 커밋을 알려 주지 않았습니다.')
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
