// Reattaches a retained bot automation run after restart so it watches its turn and delivers its result.
import type {
  Automation,
  AutomationBotResultsTo
} from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { Bot } from '../../../shared/bot-types'
import { botAutomationSetup, botOnSetup } from '../../../shared/bots/bot-agent-setup'
import { runtimeBotAutomationSessions } from '../../bots/bot-automation-sessions'
import { runtimeBotRunResults } from '../../bots/bot-run-results'
import type { BotRunSend } from '../../bots/bot-run-turn-watch'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { watchAndDeliverBotRun } from '../bot-run-watch-delivery'
import type { AutomationRunCompletionObservation } from './run-completion-watcher'
import { resolveAutomationChatRunMessageId } from './runtime-chat-run-observer'

export type ReattachedBotRunDeliveryTarget = {
  runsIn: 'new' | 'chat'
  resultsTo: AutomationBotResultsTo
  ownsConversation: boolean
}

/** Rebuilds delivery target from the persisted automation and run. */
export function resolveReattachedBotRunDeliveryTarget(
  automation: Pick<Automation, 'bot'>,
  _run: Pick<AutomationRun, 'trigger' | 'event'>,
  _bot: Pick<Bot, 'id'>,
  _sessionId: string
): ReattachedBotRunDeliveryTarget {
  const runsIn = automation.bot?.runsIn ?? 'new'
  const saved = automation.bot?.resultsTo ?? 'chat'
  return {
    runsIn,
    resultsTo: saved === 'thread' ? 'none' : saved,
    ownsConversation: runsIn === 'new'
  }
}

/** Rebuilds the send fingerprint from the run's journal submission or queued card; null when absent. */
export async function rebuildBotRunSend(
  host: Pick<StructuredAgentSessionHost, 'conversation'>,
  sessionId: string,
  messageId: string,
  signal: AbortSignal
): Promise<BotRunSend | null> {
  signal.throwIfAborted()
  const opened = await host.conversation(sessionId)
  signal.throwIfAborted()
  const [submission, card, linked] = await Promise.all([
    opened.journal.reads.submission(messageId),
    opened.journal.queuedMessages.get(messageId),
    opened.journal.reads.input({ kind: 'linked-to', messageId })
  ])
  signal.throwIfAborted()
  const fingerprint =
    submission?.payloadFingerprint ??
    linked.submissions.at(-1)?.payloadFingerprint ??
    card?.fingerprint ??
    null
  return fingerprint === null ? null : { sessionId, clientMessageId: messageId, fingerprint }
}

/** Observes a reattached bot run through the same turn watch and delivery path as launch. */
export async function observeBotAutomationRun(
  runtime: OrcaRuntimeService,
  run: AutomationRun,
  automation: Automation,
  signal: AbortSignal
): Promise<AutomationRunCompletionObservation | null> {
  const botTarget = automation.bot
  const sessionId = run.chatSessionId
  if (!botTarget || !sessionId) {
    return null
  }
  const rawBot = runtime.bots?.list().find((entry) => entry.id === botTarget.botId)
  if (!rawBot) {
    return null
  }
  const setup = botAutomationSetup(botTarget, rawBot)
  const bot = setup.own ? botOnSetup(rawBot, setup) : rawBot
  await runtime.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  if (!host) {
    throw new Error('Chat session unavailable')
  }
  const messageId = resolveAutomationChatRunMessageId(undefined, run, true)
  if (!messageId) {
    return null
  }
  const send = await rebuildBotRunSend(host, sessionId, messageId, signal)
  if (!send) {
    return null
  }
  const deliveryTarget = resolveReattachedBotRunDeliveryTarget(automation, run, bot, sessionId)
  const results = runtimeBotRunResults(runtime)
  const turns = await results.watch()
  const sessions = runtimeBotAutomationSessions(runtime)
  return watchAndDeliverBotRun({
    turns,
    send,
    results,
    sessions,
    automation,
    run,
    bot,
    ...deliveryTarget,
    signal
  })
}
