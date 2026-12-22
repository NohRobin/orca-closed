import { ClaudeHelperKillPoller } from '../../../shared/agent-hook-listener/providers/claude/transcripts/claude-helper-kill-poller'
import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import type { AgentHookSource } from '../../../shared/agent-hook-listener/transport/agent-hook-relay'
import { RelayStatusExpiryTimers } from './agent-hook-expiry-timers'
import { AgentHookStopTranscriptReads } from './agent-hook-stop-transcript-reads'

export type AgentHookResultRetryHost = {
  state: HookListenerState
  env: string
  /** Why: must be read live — a retry armed before stop() must not resurrect on a downed server. */
  isListening: () => boolean
  applyEvent: (
    event: AgentHookEventPayload,
    source: AgentHookSource,
    env?: string,
    version?: string
  ) => AgentHookEventPayload | undefined
}

export class AgentHookResultRetryScheduler {
  private readonly claudeHelperKills: ClaudeHelperKillPoller
  readonly expiryTimers: RelayStatusExpiryTimers
  readonly stopTranscriptReads: AgentHookStopTranscriptReads

  constructor(host: AgentHookResultRetryHost) {
    this.stopTranscriptReads = new AgentHookStopTranscriptReads(host)
    this.claudeHelperKills = new ClaudeHelperKillPoller(host.state, {
      current: (paneKey) => host.state.lastStatusByPaneKey.get(paneKey),
      publish: (event) => {
        host.applyEvent(event, 'claude')
      },
      listening: host.isListening
    })
    this.expiryTimers = new RelayStatusExpiryTimers(host)
  }

  clearAll(): void {
    this.stopTranscriptReads.clearAll()
    this.claudeHelperKills.clearAll()
    this.expiryTimers.clearAll()
  }

  clearPane(paneKey: string): void {
    this.claudeHelperKills.clear(paneKey)
  }

  observeClaudeHook(row: AgentHookEventPayload, receivedAt?: number): void {
    this.claudeHelperKills.schedule(row, receivedAt)
  }

  activateClaudeHelperObservations(): void {
    this.claudeHelperKills.activate()
  }
}
