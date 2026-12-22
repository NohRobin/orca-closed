import type { RuntimeTerminalAgentStatusEvent } from './terminal-agent-status-events'
import { OrcaRuntimeWithApplyTrackedPtyTitle } from './terminal-title-observation'

type TerminalAgentStatusTarget = Pick<
  RuntimeTerminalAgentStatusEvent,
  'source' | 'paneKey' | 'tabId' | 'worktreeId' | 'connectionId' | 'terminalHandle'
>

export abstract class RuntimeTerminalAgentStatusTargets extends OrcaRuntimeWithApplyTrackedPtyTitle {
  abstract getAgentStatusTerminalHandleForPaneKey(paneKey: string): string | undefined

  protected override onPtyStopSettled(ptyId: string, stopped: boolean): void {
    this.openCodeRunLifetime.onStopSettled(ptyId, stopped)
  }

  /** The panes a PTY's in-band status belongs to: its mounted leaves, else its own pane record. */
  protected resolveTerminalAgentStatusTargets(ptyId: string): TerminalAgentStatusTarget[] {
    const targets = new Map<string, TerminalAgentStatusTarget>()
    const pty = this.ptysById.get(ptyId)
    const connectionId = pty?.connectionId ?? null
    for (const leaf of this.getLeavesForPty(ptyId)) {
      const paneKey = this.makeRuntimePaneKey(leaf)
      targets.set(paneKey, {
        source: 'mounted-leaf',
        paneKey,
        tabId: leaf.tabId,
        worktreeId: leaf.worktreeId,
        connectionId
      })
    }
    const recorded = targets.size === 0 && pty ? this.paneOfPty(pty) : null
    if (pty && recorded?.paneKey) {
      targets.set(recorded.paneKey, {
        source: 'pty-record',
        paneKey: recorded.paneKey,
        tabId: recorded.tabId ?? undefined,
        worktreeId: pty.worktreeId,
        connectionId
      })
    }
    // Why once per chunk and not per payload: the same lookup the renderer-facing IPC boundary
    // runs, and it is the pane's only durable join back to its terminal once the pane key moves.
    if (this.onTerminalAgentStatus) {
      for (const target of targets.values()) {
        const terminalHandle = this.getAgentStatusTerminalHandleForPaneKey(target.paneKey)
        if (terminalHandle) {
          target.terminalHandle = terminalHandle
        }
      }
    }
    return [...targets.values()]
  }
}
