import { useCallback } from 'react'
import { toast } from 'sonner'

import type { ChecksPanelCheckAndReviewActionsInput } from './check-and-review-action-dependencies'

type RefreshLinkedGitHubPullRequest = (linkedPRNumber: number) => Promise<void>

export function useChecksPanelReviewLinkActions(
  model: ChecksPanelCheckAndReviewActionsInput,
  _refreshLinkedGitHubPullRequest: RefreshLinkedGitHubPullRequest
) {
  const { activeWorktree, activeWorktreeId, activeReview, updateWorktreeMeta, openModal } = model
  const handleUnlinkReview = useCallback(async () => {
    if (
      !activeWorktreeId ||
      !activeWorktree ||
      !activeReview ||
      activeWorktree.linkedGiteaPR !== activeReview.number
    ) {
      return
    }
    const result = await updateWorktreeMeta(
      activeWorktreeId,
      { linkedGiteaPR: null },
      { executionHostId: activeWorktree.hostId }
    )
    if (!result.ok) {
      toast.error(result.error)
    }
  }, [activeWorktreeId, activeWorktree, activeReview, updateWorktreeMeta])
  const handleLinkAnotherReview = useCallback(() => {
    if (!activeWorktreeId || !activeWorktree) {
      return
    }
    openModal('edit-meta', {
      worktreeId: activeWorktreeId,
      repoId: activeWorktree.repoId,
      executionHostId: activeWorktree.hostId,
      currentDisplayName: activeWorktree.displayName,
      currentComment: activeWorktree.comment,
      focus: 'pr'
    })
  }, [activeWorktree, activeWorktreeId, openModal])
  return {
    handleUnlinkReview,
    handleLinkAnotherReview,
    handleLinkSuppressedPullRequest: handleLinkAnotherReview
  }
}
