import { useMemo, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  type CmdJTaskSourceUrl,
  getCmdJTaskUrlCreatePreview
} from '@/lib/workspace/search/worktrees/worktree-palette-task-url-match'
import type { GitHubWorkItem, LinearIssue } from '@/lib/work-items/removed-work-item-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { WorktreePaletteRequestGuard } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'

export type CmdJLinearIssuePreview = {
  query: string
  issue: LinearIssue | null
  loading: boolean
  initialRepoId: string | null
  sourceContext: TaskSourceContext | null
}

export type CmdJGitHubWorkItemPreview = {
  query: string
  item: GitHubWorkItem | null
  loading: boolean
  initialRepoId: string | null
  sourceContext: TaskSourceContext | null
}

export function useWorktreeJumpPaletteTaskUrl({
  taskSourceUrl,
  createLookupGuard
}: {
  openSession: object | null
  createWorktreeName: string
  taskSourceUrl: CmdJTaskSourceUrl | null
  createLookupGuard: WorktreePaletteRequestGuard
}) {
  const t = useTranslate()
  const linearIssueUrlIntent = taskSourceUrl?.provider === 'linear' ? taskSourceUrl.intent : null
  const githubUrlLink = taskSourceUrl?.provider === 'github' ? taskSourceUrl.link : null
  const taskUrlCreatePreview = useMemo(
    () => (taskSourceUrl ? getCmdJTaskUrlCreatePreview(taskSourceUrl, t) : null),
    [taskSourceUrl, t]
  )
  const linearLookupRef = useRef<{
    query: string
    lease: { wait: () => Promise<CmdJLinearIssuePreview> }
  } | null>(null)
  const githubLookupRef = useRef<{
    query: string
    promise: Promise<CmdJGitHubWorkItemPreview>
  } | null>(null)

  return {
    linearIssueUrlIntent,
    githubUrlLink,
    taskUrlCreatePreview,
    currentLinearIssuePreview: null as CmdJLinearIssuePreview | null,
    currentGitHubWorkItemPreview: null as CmdJGitHubWorkItemPreview | null,
    linearLookupRef,
    githubLookupRef,
    showLinearLoadingFeedback: false,
    createLookupGuard
  }
}

export type WorktreeJumpPaletteTaskUrl = ReturnType<typeof useWorktreeJumpPaletteTaskUrl>
