import type { AppState } from '../../../types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { GitHubPRRefreshCandidate } from '../../../../../../shared/github/pull-requests/refresh/pull-request-refresh-types'
import { getHostedReviewCacheKey } from '../hosted-review-cache-identity'

export function shouldCoordinateVisibleGitHubReview(
  _state: AppState,
  _worktree: Worktree,
  _candidate: GitHubPRRefreshCandidate
): boolean {
  return false
}

export function hasNonGitHubReview(
  state: AppState,
  worktree: Worktree,
  candidate: GitHubPRRefreshCandidate
): boolean {
  if (worktree.linkedGiteaPR != null) {
    return true
  }
  const key = getHostedReviewCacheKey(
    candidate.repoPath,
    candidate.branch,
    state.settings,
    candidate.repoId,
    candidate.connectionId,
    candidate.executionHostId,
    true
  )
  const hosted = state.hostedReviewCache[key]
  return hosted?.data != null
}
