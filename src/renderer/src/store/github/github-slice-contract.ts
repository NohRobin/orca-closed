import type { StoreApi } from 'zustand'
import type { ClassifiedError } from '../../../../shared/errors/classified-error'
import type {
  GitHubPRRefreshEvent,
  PRSnapshotReply,
  GitHubPRRefreshReason
} from '../../../../shared/github/pull-requests/refresh/pull-request-refresh-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../shared/github/repositories/repository-identity'
import type { IssueInfo, PRInfo } from '../../../../shared/github/pull-requests/pull-request-types'
import type { IssueSourcePreference } from '../../../../shared/repository/repo-types'
import type { TaskSourceContext } from '../../../../shared/work-items/task-source-context'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  CacheEntry,
  FetchOptions,
  GitHubPRFallbackSource,
  ProjectViewCacheEntry,
  RepoScopedFetchOptions,
  WorkItemsCacheError,
  WorkItemsCacheSources
} from './cache/cache-model'
import type { PRRefreshState, PRRefreshStateClearToken } from './refresh/pr-refresh-state'
import type {
  PRCheckDetail,
  PRCheckRunDetails
} from '@/lib/source-control/review/presentation/check-types'
import type {
  GitHubCommentResult,
  GitHubReactionContent,
  PRComment
} from '@/lib/source-control/review/presentation/comment-types'

import type { GitHubWorkItem } from '@/lib/work-items/removed-work-item-types'

export type {
  PRCheckDetail,
  PRCheckRunDetails,
  PRComment,
  GitHubCommentResult,
  GitHubReactionContent,
  GitHubWorkItem
}
export type GitHubProjectTable = Record<string, unknown>
export type GitHubProjectFieldMutationValue = unknown
export type GetProjectViewTableResult = Record<string, unknown>
export type GitHubProjectMutationResult = Record<string, unknown>
export type GetProjectViewTableArgs = Record<string, unknown>

export type GitHubWorkItemRepoArg = {
  repoId: string
  path: string
  executionHostId?: string | null
  sourceContext?: TaskSourceContext | null
  hostUnreachable?: boolean
}

export type GitHubSlice = {
  prCache: Record<string, CacheEntry<PRInfo>>
  issueCache: Record<string, CacheEntry<IssueInfo>>
  checksCache: Record<string, CacheEntry<PRCheckDetail[]>>
  commentsCache: Record<string, CacheEntry<PRComment[]>>
  reviewThreadResolutionsInFlight: Record<string, string>
  prRefreshSequences: Record<string, number>
  prRefreshStates: Record<string, PRRefreshState>
  prVisibleRefreshGeneration: number
  reviewVisibility: StoreApi<{
    cards: readonly string[]
    reported: readonly string[]
  }>
  setVisibleReviewCardWorktreeIds: (ids: readonly string[]) => void
  visibleItemPageReviewWorktreeIds: readonly string[]
  setVisibleItemPageReviewWorktreeIds: (ids: readonly string[]) => void
  workItemsCache: Record<string, CacheEntry<readonly GitHubWorkItem[]>>
  fetchPRForBranch: (
    repoPath: string,
    branch: string,
    options?: RepoScopedFetchOptions & {
      worktreeId?: string
      linkedPRNumber?: number | null
      fallbackPRNumber?: number | null
      fallbackPRSource?: GitHubPRFallbackSource | null
      reason?: GitHubPRRefreshReason
      userRefresh?: boolean
      selected?: boolean
      background?: boolean
      onReadOutcome?: (outcome: PRSnapshotReply) => void
      signal?: AbortSignal
    }
  ) => Promise<PRInfo | null>
  fetchIssue: (
    repoPath: string,
    number: number,
    options?: RepoScopedFetchOptions & { ownerRepo?: GitHubOwnerRepo; background?: boolean }
  ) => Promise<IssueInfo | null>
  fetchPRChecks: (
    repoPath: string,
    prNumber: number,
    branch?: string,
    headSha?: string,
    prRepo?: GitHubOwnerRepo | null,
    options?: RepoScopedFetchOptions & {
      throwOnError?: boolean
      wakeWslDistro?: boolean
      userRefresh?: boolean
      background?: boolean
    }
  ) => Promise<PRCheckDetail[]>
  fetchPRCheckDetails: (
    repoPath: string,
    args: {
      checkRunId?: number
      workflowRunId?: number
      checkName?: string
      url?: string | null
      prRepo?: GitHubOwnerRepo | null
    },
    options?: RepoScopedFetchOptions
  ) => Promise<PRCheckRunDetails | null>
  fetchPRComments: (
    repoPath: string,
    prNumber: number,
    options?: RepoScopedFetchOptions & { prRepo?: GitHubOwnerRepo | null; userRefresh?: boolean }
  ) => Promise<PRComment[]>
  readPRComments: (
    ...args: Parameters<GitHubSlice['fetchPRComments']>
  ) => Promise<PRComment[] | null>
  addPRConversationComment: (
    repoPath: string,
    prNumber: number,
    body: string,
    options?: RepoScopedFetchOptions & { prRepo?: GitHubOwnerRepo | null }
  ) => Promise<GitHubCommentResult>
  addPRReviewCommentReply: (
    repoPath: string,
    prNumber: number,
    commentId: number,
    body: string,
    options?: RepoScopedFetchOptions & {
      prRepo?: GitHubOwnerRepo | null
      threadId?: string
      path?: string
      line?: number
    }
  ) => Promise<GitHubCommentResult>
  setPRCommentReaction: (
    repoPath: string,
    prNumber: number,
    reactionSubjectId: string,
    content: GitHubReactionContent,
    reacted: boolean,
    options?: RepoScopedFetchOptions & { prRepo?: GitHubOwnerRepo | null }
  ) => Promise<boolean>
  resolveReviewThread: (
    repoPath: string,
    prNumber: number,
    threadId: string,
    resolve: boolean,
    options?: RepoScopedFetchOptions & { prRepo?: GitHubOwnerRepo | null }
  ) => Promise<boolean>
  initGitHubCache: () => Promise<void>
  refreshAllGitHub: () => void
  refreshGitHubForWorktree: (worktreeId: string, executionHostId?: string) => void
  refreshGitHubForWorktreeIfStale: (worktreeId: string) => void
  enqueueGitHubPRRefresh: (
    worktreeId: string,
    reason: GitHubPRRefreshReason,
    priority?: number,
    executionHostId?: string
  ) => void
  reportVisibleGitHubPRRefreshCandidates: (
    worktreeIds: string[],
    generation: number
  ) => Promise<void>
  bumpGitHubPRVisibleRefreshGeneration: () => void
  applyGitHubPRRefreshEvent: (event: GitHubPRRefreshEvent) => void
  getEffectiveGitHubPRRefreshState: (cacheKey: string, now?: number) => PRRefreshState | undefined
  expireGitHubPRRefreshState: (
    cacheKey: string,
    token: PRRefreshStateClearToken,
    now?: number
  ) => void
  getCachedWorkItems: (
    repoId: string,
    limit: number,
    query: string,
    repoPath?: string,
    sourceContext?: TaskSourceContext | null
  ) => readonly GitHubWorkItem[] | null
  getWorkItemsSourcesAndError: (
    repoId: string,
    limit: number,
    query: string,
    repoPath?: string
  ) => { sources: WorkItemsCacheSources | null; error: WorkItemsCacheError | null }
  getWorkItemsAnySourcesForRepo: (
    repoId: string,
    limit: number,
    repoPath?: string
  ) => WorkItemsCacheSources | null
  fetchWorkItems: (
    repoId: string,
    repoPath: string,
    limit: number,
    query: string,
    options?: FetchOptions
  ) => Promise<readonly GitHubWorkItem[] | undefined>
  fetchWorkItemsAcrossRepos: (
    repos: GitHubWorkItemRepoArg[],
    perRepoLimit: number,
    displayLimit: number,
    query: string,
    options?: FetchOptions
  ) => Promise<
    | {
        items: GitHubWorkItem[]
        failedCount: number
        githubUnavailable: boolean
        requestFailureCount?: number
      }
    | undefined
  >
  fetchWorkItemsNextPage: (
    repos: GitHubWorkItemRepoArg[],
    perRepoLimit: number,
    displayLimit: number,
    query: string,
    page: number,
    options?: Pick<FetchOptions, 'noCache' | 'requireComplete' | 'wakeWslDistro'>
  ) => Promise<
    | {
        items: GitHubWorkItem[]
        failedCount: number
        errorTypes: ClassifiedError['type'][]
      }
    | undefined
  >
  countWorkItemsAcrossRepos: (
    repos: GitHubWorkItemRepoArg[],
    query: string,
    perRepoLimit: number,
    options?: Pick<FetchOptions, 'wakeWslDistro'>
  ) => Promise<{ totalCount: number; totalPages: number } | undefined>
  prefetchWorkItems: (
    repoId: string,
    repoPath: string,
    limit?: number,
    query?: string,
    options?: Pick<FetchOptions, 'sourceContext' | 'wakeWslDistro'>
  ) => void
  patchWorkItem: (
    itemId: string,
    patch: Partial<GitHubWorkItem> | ((row: GitHubWorkItem) => Partial<GitHubWorkItem>),
    repoId?: string | null,
    options?: Record<string, unknown>
  ) => void
  workItemsInvalidationNonce: number
  setIssueSourcePreference: (
    repoId: string,
    repoPath: string,
    preference: IssueSourcePreference,
    hostId: ExecutionHostId
  ) => Promise<void>
  evictGitHubRepoCaches: (repoId: string, repoPath?: string, hostId?: ExecutionHostId) => void
  projectViewCache: Record<string, ProjectViewCacheEntry<GitHubProjectTable>>
  fetchProjectViewTable: (
    sourceTarget: RuntimeClientTarget,
    args: GetProjectViewTableArgs,
    options?: FetchOptions
  ) => Promise<GetProjectViewTableResult>
  updateProjectFieldValue: (
    cacheKey: string,
    rowId: string,
    fieldId: string,
    value: GitHubProjectFieldMutationValue
  ) => Promise<GitHubProjectMutationResult>
  clearProjectFieldValue: (
    cacheKey: string,
    rowId: string,
    fieldId: string
  ) => Promise<GitHubProjectMutationResult>
  patchProjectIssueOrPr: (
    cacheKey: string,
    rowId: string,
    updates: Record<string, unknown>
  ) => Promise<GitHubProjectMutationResult>
  patchProjectRowIssueType: (
    cacheKey: string,
    rowId: string,
    issueType: { id: string; name: string; color: string | null; description: string | null } | null
  ) => Promise<GitHubProjectMutationResult>
  patchProjectRowContent: (
    cacheKey: string,
    rowId: string,
    patch: Record<string, unknown>
  ) => void
}
