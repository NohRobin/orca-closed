import { branchRefLabel } from '../git/refs/branch-ref-label'
import type { WorkspaceLinkedItem as FolderWorkspaceLinkedTask } from '../worktree/types'
import {
  getLinkedWorkItemWorkspaceName,
  type WorkspaceIntentName,
  type WorkspaceIntentWorkItem
} from '../workspace/naming/workspace-name'
import { isWorkItemLookupText } from './work-item-lookup-text'

export type WorkspaceSourceProvider = FolderWorkspaceLinkedTask['provider']

export type WorkspaceSourceLinkedItem = FolderWorkspaceLinkedTask & {
  linearWorkspaceId?: string
  linearOrganizationUrlKey?: string
  linearBranchName?: string
}

export type WorkspaceSourceItemLike = Omit<WorkspaceSourceLinkedItem, 'provider'> & {
  provider?: WorkspaceSourceProvider
}

export type WorkspaceSourceSelectionKind = 'branch' | 'gitea-pr' | 'gitea-issue'

export type WorkspaceSourceSelection = {
  kind: WorkspaceSourceSelectionKind
  label: string
  url?: string
}

export function getWorkspaceSourceProvider(item: WorkspaceSourceItemLike): WorkspaceSourceProvider {
  return item.provider ?? 'gitea'
}

export function shouldApplyWorkspaceSourceAutoName(args: {
  currentName: string
  lastAutoName: string
  lookupTextIsQuery?: boolean
}): boolean {
  return (
    !args.currentName.trim() ||
    args.currentName === args.lastAutoName ||
    // A selected source exposes a name field; its manual edits are no longer lookup queries.
    (args.lookupTextIsQuery !== false && isWorkItemLookupText(args.currentName))
  )
}

function toWorkspaceIntentItem(item: WorkspaceSourceItemLike): WorkspaceIntentWorkItem {
  return { ...item, provider: getWorkspaceSourceProvider(item) }
}

export function getWorkspaceSourceName(item: WorkspaceSourceItemLike): WorkspaceIntentName {
  return getLinkedWorkItemWorkspaceName(toWorkspaceIntentItem(item))
}

export function buildWorkspaceSourceSelection(args: {
  linkedWorkItem: WorkspaceSourceItemLike | null
  baseBranch?: string
}): WorkspaceSourceSelection | null {
  const { linkedWorkItem, baseBranch } = args
  if (!linkedWorkItem) {
    return baseBranch ? { kind: 'branch', label: branchRefLabel(baseBranch) } : null
  }
  const kind: WorkspaceSourceSelectionKind =
    linkedWorkItem.type === 'pr' ? 'gitea-pr' : 'gitea-issue'
  return {
    kind,
    label:
      linkedWorkItem.number === 0
        ? linkedWorkItem.title
        : `#${linkedWorkItem.number} ${linkedWorkItem.title}`,
    url: linkedWorkItem.url
  }
}

export function shouldPreserveWorkspaceSourceOnRepoChange(
  _item: WorkspaceSourceItemLike | null
): boolean {
  return false
}
