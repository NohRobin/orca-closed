// Cross-repo review attachment holds and cross-platform file-link path containment for bot cleanup.
import { botItemPrRefOfUrl } from '../../../shared/bots/bot-items'
import type { PRInfo } from '../../../shared/github/pull-requests/pull-request-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  readWorkspaceReviewPR,
  type PRCacheView
} from '../../../shared/sidebar-list/feed-facts/workspace-review-facts'
import { getReadonlyWorkspaceAttachments } from '../../../shared/workspace-attachments/workspace-attachments'
import type { Worktree } from '../../../shared/worktree/types'
import {
  buildHeldFileAncestorKeySet,
  normalizePathForContainment
} from '../../bots/bot-item-file-path-containment'

export { normalizePathForContainment } from '../../bots/bot-item-file-path-containment'

export type WorktreeReviewView = Pick<
  Worktree,
  | 'branch'
  | 'linkedPR'
  | 'suppressedGitHubPR'
  | 'linkedItems'
  | 'linkedWorkItem'
  | 'linkedTaskSourceContext'
  | 'linkedGitLabMR'
  | 'linkedBitbucketPR'
  | 'linkedAzureDevOpsPR'
  | 'linkedGiteaPR'
>

export function toWorktreeReviewView(
  branch: string,
  meta: Partial<Omit<WorktreeReviewView, 'branch'>> | undefined
): WorktreeReviewView {
  return {
    branch,
    linkedPR: meta?.linkedPR ?? null,
    suppressedGitHubPR: meta?.suppressedGitHubPR,
    linkedItems: meta?.linkedItems,
    linkedWorkItem: meta?.linkedWorkItem,
    linkedTaskSourceContext: meta?.linkedTaskSourceContext,
    linkedGitLabMR: meta?.linkedGitLabMR,
    linkedBitbucketPR: meta?.linkedBitbucketPR,
    linkedAzureDevOpsPR: meta?.linkedAzureDevOpsPR,
    linkedGiteaPR: meta?.linkedGiteaPR
  }
}

type ReviewPRRepo = Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'>
type ReadPrVerifiedAt = (repo: ReviewPRRepo, branch: string, prNumber: number) => number | undefined

export function hasStaleUnlinkedClosedPR(
  _worktree: WorktreeReviewView,
  _repo: ReviewPRRepo,
  _prCache: PRCacheView<PRInfo>,
  _now?: number,
  _readPrVerifiedAt?: ReadPrVerifiedAt
): boolean {
  return false
}

export function hasOpenOrUnverifiedReviewHold(args: {
  worktree: WorktreeReviewView
  repo: ReviewPRRepo
  prCache: PRCacheView<PRInfo>
  now?: number
  readPrVerifiedAt?: ReadPrVerifiedAt
}): boolean {
  const { worktree, repo, prCache } = args
  const cachedPr = readWorkspaceReviewPR(worktree, repo, prCache)
  if (cachedPr && cachedPr.state !== 'merged' && cachedPr.state !== 'closed') {
    return true
  }
  const reviewAttachments = getReadonlyWorkspaceAttachments(worktree).filter(
    (item) => item.type === 'pr' || item.type === 'mr'
  )
  return reviewAttachments.length > 0
}

function addPrUrlAndCanonicalRef(refs: Set<string>, rawUrl: string): void {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return
  }
  refs.add(trimmed)
  const canonical = botItemPrRefOfUrl(trimmed)
  if (canonical) {
    refs.add(canonical)
  }
}

/** Collects canonical (`owner/repo#n`) and URL PR refs a worktree can match in `item_links(kind='pr'|'url')`. */
export function collectWorktreePrItemRefs(
  worktree: WorktreeReviewView,
  repo: Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'>,
  prCache: PRCacheView<PRInfo>
): string[] {
  const refs = new Set<string>()
  const pr = readWorkspaceReviewPR(worktree, repo, prCache)
  if (pr?.url) {
    addPrUrlAndCanonicalRef(refs, pr.url)
  }
  for (const attachment of getReadonlyWorkspaceAttachments(worktree)) {
    if (attachment.type !== 'pr' && attachment.type !== 'mr') {
      continue
    }
    if (attachment.url) {
      addPrUrlAndCanonicalRef(refs, attachment.url)
    }
  }
  return [...refs]
}

/** O(worktrees + fileLinks × pathDepth) containment index: which worktrees contain an active bot-item file link. */
export function buildHeldFileWorktreeIds(
  worktrees: readonly { worktreeId: string; path: string }[],
  filePaths: readonly string[]
): ReadonlySet<string> {
  if (worktrees.length === 0 || filePaths.length === 0) {
    return new Set()
  }
  const ancestorKeys = buildHeldFileAncestorKeySet(filePaths)
  const held = new Set<string>()
  for (const wt of worktrees) {
    const key = normalizePathForContainment(wt.path)
    if (key && ancestorKeys.has(key)) {
      held.add(wt.worktreeId)
    }
  }
  return held
}
