import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { PRInfo } from '../../../../../../shared/github/pull-requests/pull-request-types'
import type { Worktree } from '../../../../../../shared/worktree/types'

type LinkedReviewMetadataProvider = Exclude<HostedReviewInfo['provider'], 'unsupported'>

export function isCachedMergedBranchPRCurrentForWorktree(
  cachedPR: PRInfo | HostedReviewInfo | null | undefined,
  worktree: Pick<Worktree, 'head'>
): boolean {
  return (
    cachedPR?.state === 'merged' &&
    typeof cachedPR.headSha === 'string' &&
    cachedPR.headSha.length > 0 &&
    typeof worktree.head === 'string' &&
    worktree.head.length > 0 &&
    // A merged PR still belongs to a worktree behind web/update-branch commits; match main’s containment rule.
    (cachedPR.headSha === worktree.head || cachedPR.confirmedContainedHeadOid === worktree.head)
  )
}

export type WorktreeCardPrDisplay =
  | HostedReviewInfo
  | {
      provider: LinkedReviewMetadataProvider
      number: number
      title: string
      state?: HostedReviewInfo['state']
      url?: string
      status?: HostedReviewInfo['status']
      checksSummary?: HostedReviewInfo['checksSummary']
    }

type WorktreeCardPrDisplayOptions = {
  reviewHintKey?: string
  /** GitHub PR number proven by a branch-scoped lookup. */
  branchLookupGitHubPRNumber?: number | null
  suppressedGitHubPR?: number | null
}

function makeLinkedReviewFallback(
  provider: LinkedReviewMetadataProvider,
  number: number,
  review: HostedReviewInfo | null | undefined,
  t: Translate = translate
): WorktreeCardPrDisplay {
  const unavailable = t(
    'auto.components.sidebar.worktreeCardPrDisplay.prDetailsUnavailable',
    'PR details unavailable'
  )
  const loading = t('auto.components.sidebar.worktreeCardPrDisplay.loadingPr', 'Loading PR...')
  return {
    provider,
    number,
    // Persisted review links must remain visible while provider details warm up.
    title: review === null ? unavailable : loading
  }
}

export function getWorktreeCardPrDisplay(
  review: HostedReviewInfo | null | undefined,
  _linkedPR: number | null,
  _linkedGitLabMR: number | null = null,
  _linkedBitbucketPR: number | null = null,
  _linkedAzureDevOpsPR: number | null = null,
  linkedGiteaPR: number | null = null,
  _options: WorktreeCardPrDisplayOptions = {},
  t?: Translate
): WorktreeCardPrDisplay | null {
  if (review) {
    if (review.provider === 'unsupported') {
      return review
    }
    if (linkedGiteaPR === null) {
      return review
    }
    if (review.number === linkedGiteaPR) {
      return review
    }
    return makeLinkedReviewFallback(review.provider, linkedGiteaPR, undefined, t)
  }

  if (linkedGiteaPR !== null) {
    return makeLinkedReviewFallback('gitea', linkedGiteaPR, review, t)
  }

  return null
}
