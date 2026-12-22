import type { OpenWorkspaceBrowserTabRequest } from '@/lib/browser/workspace/workspace-browser-tab-open'
import type { TabEntryActionClassification } from './tab-create-entry-classifier'

type NetworkTabEntryClassification = Extract<
  TabEntryActionClassification,
  { kind: 'explicit-url' | 'host-url' }
>

export function isNetworkTabEntry(
  classification: TabEntryActionClassification
): classification is NetworkTabEntryClassification {
  return classification.kind === 'explicit-url' || classification.kind === 'host-url'
}

export function getNetworkTabRequest(
  classification: NetworkTabEntryClassification,
  { worktreeId, groupId }: { worktreeId: string; groupId: string }
): OpenWorkspaceBrowserTabRequest {
  const target = { workspaceId: worktreeId, targetGroupId: groupId }
  return { ...target, url: classification.url, intent: { kind: 'url' } }
}
