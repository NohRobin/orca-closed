import type { AutomationTriggeredBy } from '../../bots/bot-acts-for'
import type { BotItemOwner } from '../../bots/bot-item-owner'
import type { TookOverNotice } from '../../native-chat/took-over-notice'
import type { AutomationRunMessage } from '../../automations/automation-run-message'

/** What Orca writes on a message it delivers to a bot. */
export type AgentJournalBotMessageFields = {
  origin?:
    | 'bot-created'
    | 'card-answer'
    | 'took-over'
    | 'automation-run'
    | 'restart-continuation'
  /** Beside `automation-run`: the run as delivered. Host-written, never sent to the agent. */
  automationRun?: AutomationRunMessage
  /** Beside `took-over`: the workspace and the owner's goal, for the chat's divider. Host-written. */
  tookOver?: TookOverNotice
  /** Present on a message Orca sent for a bot's automation run: where what the bot learns in its
   *  turn came from, as its memory says it. Host-written, like `from`. */
  memorySource?: string
  /** Beside `memorySource`: who did the event that started the run, for the record. Host-written. */
  triggeredBy?: AutomationTriggeredBy
  /** Owning bot of an item-mail card preserved across a human queued-message edit. Host-written, never sent to the agent. */
  itemOwner?: BotItemOwner
}
