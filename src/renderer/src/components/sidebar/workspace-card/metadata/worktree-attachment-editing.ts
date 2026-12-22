import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { WorkspaceAttachmentMutation } from '../../../../../../shared/workspace-attachments/workspace-attachment-mutation'
import { translate } from '@/i18n/i18n'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { normalizeGitRemoteUrl } from '../../../../../../shared/git/remotes/git-remote-identity'
import type { WorkspaceAttachment, Worktree } from '../../../../../../shared/worktree/types'
import type { WorktreeMeta } from '../../../../../../shared/worktree/meta-types'
import {
  getWorkspaceAttachments,
  workspaceAttachmentReferenceLabel
} from '../../../../../../shared/workspace-attachments/workspace-attachments'
import {
  getWorkspaceAttachmentKey,
  getWorkspaceAttachmentUrlScope
} from '../../../../../../shared/workspace-attachments/workspace-attachment-normalization'

import { isWorkItemLinkQueryTooLarge } from '../../../../../../shared/new-workspace/work-item-link-query-bounds'

export const ATTACHMENT_INPUT_KINDS = [
  { value: 'gitea-pr', label: () => translate('workspace.links.kind.gitea_pr', 'Gitea PR') }
] as const
export type AttachmentInputKind = (typeof ATTACHMENT_INPUT_KINDS)[number]['value']

export function isAttachmentInputKind(value: string): value is AttachmentInputKind {
  return ATTACHMENT_INPUT_KINDS.some((kind) => kind.value === value)
}

export function workspaceAttachmentProviderLabel(item: WorkspaceAttachment): string {
  return item.provider === 'gitea' ? 'Gitea' : ''
}

export function workspaceAttachmentLabel(item: WorkspaceAttachment): string {
  return workspaceAttachmentReferenceLabel(item, {
    mr: (number) => translate('workspace.links.mrReference', 'MR !{{number}}', { number }),
    pr: (number) => translate('workspace.links.prReference', 'PR #{{number}}', { number }),
    issue: (number) => translate('workspace.links.issueReference', 'Issue #{{number}}', { number })
  })
}

export function parseWorkspaceAttachmentInput(
  input: string,
  _kind: AttachmentInputKind
): WorkspaceAttachment | null {
  const value = input.trim()
  if (!value || isWorkItemLinkQueryTooLarge(value)) {
    return null
  }
  if (/^https?:\/\//i.test(value)) {
    return parseGiteaReviewUrl(value)
  }
  const number = Number(value.replace(/^[#!]/, ''))
  if (!/^[#!]?\d+$/.test(value) || !Number.isSafeInteger(number) || number <= 0) {
    return null
  }
  return { provider: 'gitea', type: 'pr', number }
}

export function buildWorkspaceAttachmentEdits({
  initial,
  draft
}: {
  initial: readonly WorkspaceAttachment[]
  draft: readonly WorkspaceAttachment[]
}): Partial<WorktreeMeta> & WorkspaceAttachmentMutation {
  return JSON.stringify(initial) === JSON.stringify(draft)
    ? {}
    : { linkedItemsBase: [...initial], linkedItems: [...draft] }
}

export function getActiveWorkspaceReviewKey(worktree: Worktree | undefined): string | null {
  if (!worktree) {
    return null
  }
  const active = getWorkspaceAttachments(worktree).find(
    (item) => item.provider === 'gitea' && item.number === worktree.linkedGiteaPR
  )
  return active ? getWorkspaceAttachmentKey(active) : null
}

function parseGiteaReviewUrl(value: string): WorkspaceAttachment | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.username || url.password) {
    return null
  }
  // Why: links copied from a review's Diff, Files or Commits tab carry that tab after the number.
  const match = /\/pulls\/(\d+)(?:\/.*)?$/.exec(url.pathname)
  if (!match) {
    return null
  }
  const number = Number(match[1])
  if (!Number.isSafeInteger(number) || number <= 0) {
    return null
  }
  return { provider: 'gitea', type: 'pr', number, url: value }
}

export function canUseWorkspaceReviewForChecks(
  item: WorkspaceAttachment,
  repo: Repo | undefined,
  knownProvider?: HostedReviewProvider
): boolean {
  return (
    item.provider === 'gitea' &&
    (!knownProvider || knownProvider === 'gitea') &&
    isWorkspaceRepositoryAttachment(item, repo)
  )
}

export function isWorkspaceRepositoryAttachment(
  item: WorkspaceAttachment,
  repo: Repo | undefined
): boolean {
  if (!item.url) {
    return true
  }
  const remoteKey = repo?.gitRemoteIdentity?.canonicalKey
  if (!remoteKey) {
    return false
  }
  try {
    return normalizeGitRemoteUrl(getWorkspaceAttachmentUrlScope(item)) === remoteKey
  } catch {
    return false
  }
}
