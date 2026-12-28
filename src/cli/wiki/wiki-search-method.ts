import type { GitWikiKeywordReason, GitWikiSearchResult } from '../../shared/git-sources/git-wiki'

const REASONS: Partial<Record<GitWikiKeywordReason['code'], string>> = {
  'not-set': '뜻 검색 모델을 설정하지 않음',
  network: '모델 서버에 연결하지 못함',
  timeout: '모델 서버가 제때 답하지 않음',
  busy: '모델 서버가 제때 답하지 않음',
  auth: '모델 서버가 키를 거부함',
  'settings-unreadable': '저장한 모델 설정을 읽지 못함',
  'external-address': '모델 주소가 사내 주소로 확인되지 않음',
  'not-found': '모델 서버에서 주소나 모델을 찾지 못함',
  rejected: '모델 서버가 요청을 거부함. 모델 이름을 확인하세요',
  redirect: '모델 서버가 다른 주소로 넘겨 거부함',
  certificate: '모델 서버의 인증서를 확인하지 못함',
  'bad-response': '모델 서버의 답을 읽지 못함',
  'wrong-dimensions': '설정한 모델과 차원이 다름',
  storage: '이 PC에 색인을 저장하지 못함'
}

function reasonText(reason: GitWikiKeywordReason): string {
  if (reason.code === 'indexing') {
    return reason.total ? `색인 만드는 중, ${reason.done ?? 0}/${reason.total}절` : '색인 만드는 중'
  }
  return (
    REASONS[reason.code] ??
    `모델 서버 오류: ${[reason.code, 'detail' in reason ? reason.detail : undefined].filter(Boolean).join(' ')}`
  )
}

/** The line the orca-wiki skill reads to know how to go on; nothing for a host too old to say. */
export function wikiSearchMethodLine({ method, reason }: GitWikiSearchResult): string[] {
  if (!method) {
    return []
  }
  return [
    method === 'semantic'
      ? '검색 방식: 뜻 검색'
      : `검색 방식: 키워드 검색${reason ? ` (${reasonText(reason)})` : ''}`
  ]
}
