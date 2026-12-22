import type { OpenCheckRunDetailsState } from '../../../../../../shared/editor/views/editor-tab-view-types'
import type { PRCheckDetail } from '@/store/github/github-slice-contract'
import type { GitHubRepositoryIdentity } from '../../../../../../shared/github/repositories/repository-identity'

export type CheckRunDetailsTabPatch = Pick<
  OpenCheckRunDetailsState,
  'requestId' | 'details' | 'loading' | 'error' | 'githubRepository'
>

let nextCheckRunDetailsRequestId = 0

export function createCheckRunDetailsRequestId(): number {
  nextCheckRunDetailsRequestId += 1
  return nextCheckRunDetailsRequestId
}

export function isSameGitHubRepository(
  a: GitHubRepositoryIdentity | null,
  b: GitHubRepositoryIdentity | null
): boolean {
  return a === b || (a?.owner === b?.owner && a?.repo === b?.repo && a?.host === b?.host)
}

export function getCheckRunTabIdentity(check: Record<string, unknown>): string {
  const detail = check as PRCheckDetail
  if (detail.checkRunId) {
    return `check-run:${detail.checkRunId}`
  }
  if (detail.workflowRunId) {
    return `workflow-run:${detail.workflowRunId}`
  }
  if (detail.url) {
    return `url:${detail.url}`
  }
  return `name:${detail.name ?? ''}`
}

export function buildCheckRunDetailsTabId(
  worktreeId: string,
  check: Record<string, unknown>,
  ownerScope?: string | null
): string {
  // Keep tab identity stable across PR head refreshes; contextKey belongs to tab state.
  const scope = ownerScope ? `@${ownerScope}` : ''
  return `${worktreeId}::check-details${scope}::${getCheckRunTabIdentity(check)}`
}

export function getCheckRunDetailsTabLabel(check: Record<string, unknown>): string {
  const detail = check as PRCheckDetail
  return detail.name ?? ''
}
