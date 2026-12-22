import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { AppState } from '@/store/types'
import { getHostedReviewCacheKey } from '@/store/slices/hosted-review/hosted-review-cache-identity'

import { getWorktreeGitIdentityDisplay } from '../../../../../../shared/worktree/row-display/git-identity-display'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { getDetachedWorkspaceReviewRequest } from './workspace-detached-review-request'
import { getWorktreeCardPrDisplay, type WorktreeCardPrDisplay } from './worktree-card-pr-display'

type HostedReviewEntry = AppState['hostedReviewCache'][string]
type PrCacheEntry = NonNullable<AppState['prCache']>[string]

/** The cache entries a worktree's review is read from; subscribe to only these. */
export function getWorktreeReviewCacheKeys(
  worktree: Worktree,
  repo: Repo | undefined,
  settings: GlobalSettings | null | undefined
): { branch: string; hostedReviewCacheKey: string; prCacheKey: string } {
  const gitIdentityDisplay = getWorktreeGitIdentityDisplay(worktree)
  const branch = gitIdentityDisplay?.kind === 'branch' ? gitIdentityDisplay.branchName : ''
  const hostedReviewCacheKey =
    getDetachedWorkspaceReviewRequest(worktree, repo)?.key ??
    (repo && branch
      ? getHostedReviewCacheKey(
          repo.path,
          branch,
          settings,
          repo.id,
          repo.connectionId,
          repo.executionHostId,
          true
        )
      : '')
  const prCacheKey = ''
  return { branch, hostedReviewCacheKey, prCacheKey }
}

/** The review a card shows, from its cache entries and linked review numbers. */
export function deriveWorktreeCardPrDisplay(
  worktree: Worktree,
  hostedReviewEntry: HostedReviewEntry | undefined,
  _prCacheEntry: PrCacheEntry | undefined,
  t: Translate = translate
): { prDisplay: WorktreeCardPrDisplay | null; cachedBranchFallbackGitHubPRNumber: number | null } {
  const review = hostedReviewEntry?.data
  const prDisplay = getWorktreeCardPrDisplay(
    review?.provider === 'gitea' ? review : hostedReviewEntry === undefined ? undefined : null,
    null,
    null,
    null,
    null,
    worktree.linkedGiteaPR ?? null,
    {},
    t
  )
  return { prDisplay, cachedBranchFallbackGitHubPRNumber: null }
}
