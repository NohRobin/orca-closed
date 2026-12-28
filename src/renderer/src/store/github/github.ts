import { translate } from '@/i18n/i18n'
import { createStore, type StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { GitHubSlice } from './github-slice-contract'

export type { GitHubSlice } from './github-slice-contract'

export const createGitHubSlice: StateCreator<AppState, [], [], GitHubSlice> = (set) => {
  const reviewVisibility = createStore<{
    cards: readonly string[]
    reported: readonly string[]
  }>(() => ({
    cards: [],
    reported: []
  }))

  return {
    prCache: {},
    issueCache: {},
    checksCache: {},
    commentsCache: {},
    reviewThreadResolutionsInFlight: {},
    prRefreshSequences: {},
    prRefreshStates: {},
    prVisibleRefreshGeneration: 0,
    reviewVisibility,
    setVisibleReviewCardWorktreeIds: (ids) => {
      reviewVisibility.setState((prev) => ({ ...prev, cards: [...ids] }))
    },
    visibleItemPageReviewWorktreeIds: [],
    setVisibleItemPageReviewWorktreeIds: (ids) => {
      set({ visibleItemPageReviewWorktreeIds: [...ids] })
    },
    workItemsCache: {},
    fetchPRForBranch: async () => null,
    fetchIssue: async () => null,
    fetchPRChecks: async () => [],
    fetchPRCheckDetails: async () => null,
    fetchPRComments: async () => [],
    readPRComments: async () => null,
    addPRConversationComment: async () => ({
      ok: false,
      error: translate('sourceControl.removedProvider.github', 'GitHub integration removed')
    }),
    addPRReviewCommentReply: async () => ({
      ok: false,
      error: translate('sourceControl.removedProvider.github', 'GitHub integration removed')
    }),
    setPRCommentReaction: async () => false,
    resolveReviewThread: async () => false,
    initGitHubCache: async () => {},
    refreshAllGitHub: () => {},
    refreshGitHubForWorktree: () => {},
    refreshGitHubForWorktreeIfStale: () => {},
    enqueueGitHubPRRefresh: () => {},
    // Gitea's visible-review refresh reads these ids too, so they outlive GitHub's removal.
    reportVisibleGitHubPRRefreshCandidates: async (ids) => {
      reviewVisibility.setState((prev) =>
        prev.reported.length === ids.length && prev.reported.every((id, i) => id === ids[i])
          ? prev
          : { ...prev, reported: [...ids] }
      )
    },
    bumpGitHubPRVisibleRefreshGeneration: () => {
      set((state) => ({ prVisibleRefreshGeneration: state.prVisibleRefreshGeneration + 1 }))
    },
    applyGitHubPRRefreshEvent: () => {},
    getEffectiveGitHubPRRefreshState: () => undefined,
    expireGitHubPRRefreshState: () => {},
    getCachedWorkItems: () => null,
    getWorkItemsSourcesAndError: () => ({ sources: null, error: null }),
    getWorkItemsAnySourcesForRepo: () => null,
    fetchWorkItems: async () => undefined,
    fetchWorkItemsAcrossRepos: async () => undefined,
    fetchWorkItemsNextPage: async () => undefined,
    countWorkItemsAcrossRepos: async () => undefined,
    prefetchWorkItems: () => {},
    patchWorkItem: () => {},
    workItemsInvalidationNonce: 0,
    setIssueSourcePreference: async () => {},
    evictGitHubRepoCaches: () => {},
    projectViewCache: {},
    fetchProjectViewTable: async () => ({ ok: false }),
    updateProjectFieldValue: async () => ({ ok: false }),
    clearProjectFieldValue: async () => ({ ok: false }),
    patchProjectIssueOrPr: async () => ({ ok: false }),
    patchProjectRowIssueType: async () => ({ ok: false }),
    patchProjectRowContent: () => {}
  }
}
