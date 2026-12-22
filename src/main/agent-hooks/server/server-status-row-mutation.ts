import type { AgentStatusObservationOrigin } from '../../../shared/agent-status/contracts/agent-status-observation'
import { resumedAcceptedTurn } from './pane-agent-turn-continuity'
import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import { RelaySessionGenerations } from './server-relay-sessions'

import type { EnrichedAgentHookEventPayload, IncomingAgentHookEvent } from './server-types'

import { ClaudeOwedNotificationExpiryTimers } from '../../../shared/agent-hook-listener/providers/claude/background-tasks/claude-owed-notification-expiry-timers'

import {
  shouldKeepClaudePermissionVisible,
  withHeldChildWaitMainAgent
} from './server-claude-status-rules'
import { AgentHookServerStatusApplication } from './server-status-application'

export abstract class AgentHookServerStatusRowMutation extends AgentHookServerStatusApplication {
  protected stripIngestOnlyFields(event: IncomingAgentHookEvent) {
    const {
      rooted: _rooted,
      liftRestartTokenFence,
      endedByUser: _endedByUser,
      spooledAgeMs: _spooledAgeMs,
      ...payload
    } = event
    return { liftRestartTokenFence, payload }
  }

  protected writeAdmittedLegacyStatusRow(
    entry: EnrichedAgentHookEventPayload,
    onCommitted?: () => void
  ): boolean {
    if (!this.writeLegacyStatusRow(entry)) {
      return false
    }
    onCommitted?.()
    return true
  }

  protected holdClaudePermissionRow(
    previous: EnrichedAgentHookEventPayload,
    incoming: AgentHookEventPayload,
    rowBefore: EnrichedAgentHookEventPayload | undefined,
    onAccepted?: () => void,
    onCommitted?: () => void
  ): EnrichedAgentHookEventPayload | null | undefined {
    if (!shouldKeepClaudePermissionVisible(previous, incoming)) {
      return null
    }
    const held = withHeldChildWaitMainAgent(previous, incoming)
    // Child prompts preserve main-agent progress and its paired shell evidence; the main agent's own waits do not.
    if (previous.toolAgentId) {
      onAccepted?.()
    }
    if (held !== previous) {
      if (
        !this.writeAdmittedLegacyStatusRow(held, previous.toolAgentId ? onCommitted : undefined)
      ) {
        return undefined
      }
      this.scheduleStatusPersist()
    } else if (previous.toolAgentId) {
      onCommitted?.()
    }
    this.commitStatusRowMutation(rowBefore, held)
    // Pushed readers need main-agent changes already visible in snapshots.
    if (held.payload !== previous.payload) {
      this.emitEnrichedStatus(held)
    }
    return held
  }

  protected preserveAcceptedTurn(
    previous: EnrichedAgentHookEventPayload | undefined,
    incoming: AgentHookEventPayload,
    before: EnrichedAgentHookEventPayload | undefined,
    origin: AgentStatusObservationOrigin,
    onCommitted?: () => void
  ): EnrichedAgentHookEventPayload | null | undefined {
    const resumed = previous && resumedAcceptedTurn(previous, incoming, origin)
    if (!resumed) {
      return null
    }
    if (!this.writeAdmittedLegacyStatusRow(resumed, onCommitted)) {
      return undefined
    }
    this.runtimeObservedStatusPaneKeys.add(resumed.paneKey)
    this.commitStatusRowMutation(before, resumed)
    this.scheduleStatusPersist()
    return resumed
  }

  protected readonly claudeOwedNotificationExpiry = new ClaudeOwedNotificationExpiryTimers(
    this.state
  )

  protected readonly relaySessions = new RelaySessionGenerations()

  private readonly publishRestatedRow = (row: AgentHookEventPayload): void => {
    if (this.server) {
      this.applyRestatedStatus(row)
    }
  }

  // Every row mutation passes here, including cancellation and pane moves.
  protected override commitStatusRowMutation(
    before: EnrichedAgentHookEventPayload | null | undefined,
    after: EnrichedAgentHookEventPayload | null | undefined,
    emit = true
  ): boolean {
    if (after) {
      this.claudeOwedNotificationExpiry.arm(after.paneKey, this.publishRestatedRow)
    }
    return super.commitStatusRowMutation(before, after, emit)
  }
}
