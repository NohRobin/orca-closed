import type { HostedReviewInfo } from '../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { AppState } from '../../types'

export function clearHostedReviewConflictingPrCache(args: {
  cache: NonNullable<AppState['prCache']>
  review: HostedReviewInfo | null
  repoPath: string
  repoId: string | undefined
  branch: string
  settings: AppState['settings']
  repo: Repo | undefined
}): NonNullable<AppState['prCache']> {
  return args.cache
}
