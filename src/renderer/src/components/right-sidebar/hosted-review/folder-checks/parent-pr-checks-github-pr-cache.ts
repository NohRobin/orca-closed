import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { PRInfo } from '../../../../../../shared/github/pull-requests/pull-request-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { AppState } from '@/store/types'
import type { ParentPrChecksCacheEntry } from './parent-pr-checks-row-types'

export function canUseParentPrChecksGitHubPRCacheEntry(
  _worktree: Worktree,
  _prEntry: ParentPrChecksCacheEntry<PRInfo> | undefined,
  _hostedReviewEntry: ParentPrChecksCacheEntry<HostedReviewInfo> | undefined
): _prEntry is ParentPrChecksCacheEntry<PRInfo> & {
  data: NonNullable<ParentPrChecksCacheEntry<PRInfo>['data']>
} {
  return false
}

export function getParentPrChecksGitHubPRCacheEntry(_args: {
  prCache: Record<string, ParentPrChecksCacheEntry<PRInfo>>
  repo: Repo
  branch: string
  settings: AppState['settings']
}): ParentPrChecksCacheEntry<PRInfo> | undefined {
  return undefined
}
