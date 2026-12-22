import { resolveWorktreeBranchLabel } from '@/lib/workspace/display/worktree-default-display-name'
import { resolvePaletteRepoForWorktree } from '@/lib/workspace/search/palette-repo-resolution'
import { getHostedReviewCacheKey } from '@/store/slices/hosted-review/hosted-review-cache-identity'
import type { AppState } from '@/store/types'
import type { HostedReviewInfo } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { selectChecksPanelReview } from '../right-sidebar/checks-panel/review-state/checks-panel-review'

type WorktreeChecksReviewIndexArgs = {
  worktrees: readonly Worktree[]
  repoByHostIdentity: ReadonlyMap<string, Repo>
  prCache: AppState['prCache'] | null
  hostedReviewCache: AppState['hostedReviewCache'] | null
  settings: AppState['settings']
}

const EMPTY_REPO_MAP: ReadonlyMap<string, Repo> = new Map()

export function buildWorktreeChecksReviewIndex({
  worktrees,
  repoByHostIdentity,
  hostedReviewCache,
  settings
}: WorktreeChecksReviewIndexArgs): Map<Worktree, HostedReviewInfo | null> {
  const reviews = new Map<Worktree, HostedReviewInfo | null>()
  if (!hostedReviewCache) {
    return reviews
  }

  for (const worktree of worktrees) {
    const repo = resolvePaletteRepoForWorktree(worktree, EMPTY_REPO_MAP, repoByHostIdentity)
    if (!repo) {
      continue
    }
    const branch = resolveWorktreeBranchLabel(worktree)
    const hostedReviewKey = getHostedReviewCacheKey(
      repo.path,
      branch,
      settings,
      repo.id,
      repo.connectionId,
      repo.executionHostId,
      true
    )
    const review = selectChecksPanelReview({
      hostedReview: hostedReviewCache[hostedReviewKey]?.data,
      pr: null,
      linkedPR: null,
      suppressedGitHubPR: null,
      linkedGitLabMR: null,
      linkedBitbucketPR: null,
      linkedAzureDevOpsPR: null,
      linkedGiteaPR: worktree.linkedGiteaPR ?? null
    })
    if (review) {
      reviews.set(worktree, review)
    } else if (worktree.linkedGiteaPR != null) {
      reviews.set(worktree, null)
    }
  }

  return reviews
}
