import type { WorkspaceAttachment } from '../../../../../../shared/worktree/types'
import { getWorkspaceAttachmentUrlScope } from '../../../../../../shared/workspace-attachments/workspace-attachment-normalization'

export function getWorkspaceAttachmentSourceLabel(item: WorkspaceAttachment): string | null {
  if (item.url) {
    try {
      const url = new URL(item.url)
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
        return getWorkspaceAttachmentUrlScope(item) ?? url.host
      }
    } catch {
      return null
    }
  }
  return null
}
