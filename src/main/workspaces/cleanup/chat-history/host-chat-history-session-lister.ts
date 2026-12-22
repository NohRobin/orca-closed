import { listAiVaultSessions } from '../../../ai-vault/listing/cached-session-list'

export function createHostChatHistorySessionLister() {
  return async (scopePaths: string[], scanSignal?: AbortSignal) =>
    (
      await listAiVaultSessions(
        { unlimited: true, scopePaths, scopeOnly: true },
        { signal: scanSignal }
      )
    ).sessions
}
