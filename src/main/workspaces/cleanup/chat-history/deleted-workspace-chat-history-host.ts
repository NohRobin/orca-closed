import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { deleteHostAiVaultSessionsPermanently } from '../../../ai-vault/deletion/host-session-delete'
import { forgetHostNativeChats, listHostNativeChats } from './deleted-workspace-native-chats'
import { buildSplitTranscriptResult } from './chat-history-cleanup-telemetry-builder'
import type { ChatHistorySweepResult } from './gone-workspace-folder-groups'
import {
  sweepDeletedWorkspaceChatHistory,
  type ChatHistorySweepOptions,
  type ChatHistorySweepParts
} from './deleted-workspace-chat-history-sweep'
import { createHostChatHistorySessionLister } from './host-chat-history-session-lister'

/** The explicit backfill / sweep against this host's real session history. */
export function deleteChatHistoryOfDeletedWorkspaces(
  store: RuntimeStore,
  signal: AbortSignal,
  onlyOrcaChats?: ReadonlySet<string>,
  options?: ChatHistorySweepOptions
): Promise<ChatHistorySweepParts> {
  const now = Date.now()
  return sweepDeletedWorkspaceChatHistory({
    store,
    now,
    signal,
    ...options,
    nativeBudgetEndsAt: onlyOrcaChats ? options?.budgetEndsAt : undefined,
    listSessions: createHostChatHistorySessionLister(),
    deleteSessions: async (targets, shouldDelete) => {
      const empty: ChatHistorySweepResult = { deleted: 0, failed: 0, freedBytes: 0 }
      const swept =
        targets.length > 0
          ? await deleteHostAiVaultSessionsPermanently(targets, shouldDelete, signal)
          : empty
      return buildSplitTranscriptResult(targets.length, swept, 0, empty)
    },
    listNativeChats: onlyOrcaChats
      ? () => listHostNativeChats().filter((chat) => onlyOrcaChats.has(chat.sessionId))
      : listHostNativeChats,
    forgetNativeChats: (chats, shouldForget) =>
      forgetHostNativeChats(chats, shouldForget, options?.orcaChatDeletion),
    isEnabled: () =>
      !onlyOrcaChats && store.getSettings().deleteAgentTranscriptsWithWorkspace === true,
    isOrcaChatsEnabled: () => store.getSettings().deleteOrcaChatsWithWorkspace === true
  })
}
