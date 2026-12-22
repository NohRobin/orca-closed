import type { AccountRestartAgent } from '../terminal-contracts'
import type { TerminalSlice, TerminalStoreGet, TerminalStoreSet } from '../terminal-state'

export function createTerminalRestartActions(
  set: TerminalStoreSet,
  get: TerminalStoreGet
): Pick<
  TerminalSlice,
  | 'consumeSuppressedPtyExit'
  | 'isPtyShutdownPending'
  | 'suppressPtyExit'
  | 'queuePaneAccountRestarts'
  | 'discardPendingPaneAccountRestarts'
  | 'consumePendingPaneAccountRestart'
> {
  return {
    consumeSuppressedPtyExit: (ptyId) => {
      let wasSuppressed = false
      set((s) => {
        if (!s.suppressedPtyExitIds[ptyId]) {
          return s
        }
        wasSuppressed = true
        const next = { ...s.suppressedPtyExitIds }
        delete next[ptyId]
        return { suppressedPtyExitIds: next }
      })
      return wasSuppressed
    },
    isPtyShutdownPending: (ptyId) => (get().pendingPtyShutdownIds[ptyId] ?? 0) > 0,
    suppressPtyExit: (ptyId) => {
      set((s) => ({
        suppressedPtyExitIds: { ...s.suppressedPtyExitIds, [ptyId]: true }
      }))
    },
    queuePaneAccountRestarts: (ptyIds, agent) => {
      if (ptyIds.length === 0) {
        return
      }
      set((s) => {
        const pendingPaneAccountRestarts = {
          ...s.pendingPaneAccountRestarts,
          ...Object.fromEntries(ptyIds.map((ptyId) => [ptyId, agent] as const))
        }
        return { pendingPaneAccountRestarts }
      })
    },
    discardPendingPaneAccountRestarts: (agent, keepPtyIds) => {
      set((s) => {
        const entries = Object.entries(s.pendingPaneAccountRestarts)
        const kept = entries.filter(
          ([ptyId, queuedAgent]) => queuedAgent !== agent || keepPtyIds?.has(ptyId)
        )
        return kept.length === entries.length
          ? s
          : { pendingPaneAccountRestarts: Object.fromEntries(kept) }
      })
    },
    consumePendingPaneAccountRestart: (ptyId) => {
      let queuedAgent: AccountRestartAgent | null = null
      set((s) => {
        const agent = s.pendingPaneAccountRestarts[ptyId]
        if (!agent) {
          return s
        }
        queuedAgent = agent
        const next = { ...s.pendingPaneAccountRestarts }
        delete next[ptyId]
        return { pendingPaneAccountRestarts: next }
      })
      return queuedAgent
    }
  }
}
