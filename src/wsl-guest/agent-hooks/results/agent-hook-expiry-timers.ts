import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import { ClaudeOwedNotificationExpiryTimers } from '../../../shared/agent-hook-listener/providers/claude/background-tasks/claude-owed-notification-expiry-timers'
import type { AgentHookSource } from '../../../shared/agent-hook-listener/transport/agent-hook-relay'

type ExpiryTimerHost = {
  state: HookListenerState
  env: string
  isListening: () => boolean
  applyEvent: (
    event: AgentHookEventPayload,
    source: AgentHookSource,
    env?: string,
    version?: string
  ) => AgentHookEventPayload | undefined
}

/** Coordinates relay-side status expiry timers (Claude owed notifications). */
export class RelayStatusExpiryTimers {
  private readonly claudeOwed: ClaudeOwedNotificationExpiryTimers

  constructor(private readonly host: ExpiryTimerHost) {
    this.claudeOwed = new ClaudeOwedNotificationExpiryTimers(host.state)
  }

  private publisher(
    source: AgentHookSource,
    env?: string,
    version?: string
  ): (row: AgentHookEventPayload) => void {
    return (row) => {
      if (this.host.isListening()) {
        this.host.applyEvent(row, source, env, version)
      }
    }
  }

  arm(source: AgentHookSource, paneKey: string, env?: string, version?: string): void {
    const publish = this.publisher(source, env, version)
    this.claudeOwed.arm(paneKey, publish)
  }

  armFromMetadata(
    paneKey: string,
    metadata: ReadonlyMap<string, { source: AgentHookSource; env?: string; version?: string }>
  ): void {
    const meta = metadata.get(paneKey)
    if (meta) {
      this.arm(meta.source, paneKey, meta.env, meta.version)
    }
  }

  spoolHandlers(
    metadata: ReadonlyMap<string, { source: AgentHookSource; env?: string; version?: string }>,
    observeClaude: (row: AgentHookEventPayload) => void
  ): {
    onAccepted: (row: AgentHookEventPayload) => void
  } {
    return {
      onAccepted: (row) => {
        observeClaude(row)
        this.armFromMetadata(row.paneKey, metadata)
      }
    }
  }

  clearAll(): void {
    this.claudeOwed.clearAll()
  }
}
