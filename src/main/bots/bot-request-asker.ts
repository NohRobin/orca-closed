// Who a bot's running turn acts for: whom its conversation acts for (recorded when it started),
// another bot's request, an automation run, or a teammate typing in a shared bot chat.
import type { AutomationRunMessage } from '../../shared/automations/automation-run-message'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  actsForOwner,
  distinctAskers,
  type AutomationTriggeredBy,
  type BotRequestAsker
} from '../../shared/bots/bot-acts-for'
import { personSendsOf } from './bot-typed-in-orca'
import type { Bot } from '../../shared/bot-types'
import { isRootTurnRecord, isRootUserMessage, turnMessages } from './bot-turn-messages'
import { readTurnWindow } from './bot-turn-window'

export type BotWakingPlace = {
  source: string
  placeId: string
  url?: string
  messageRef?: string
  resultsElsewhere?: true
}

/** What the running turn acts for. */
export type BotActingTurn = {
  rootItemId: string | null
  turnItemId?: string
  askers: BotRequestAsker[]
  askedBy: BotRequestAsker[]
  request: string | null
  actingOnRequestId: string | null
  requestIds: string[]
  wokenAt: BotWakingPlace | null
  typedByOwner?: true
  typedByAnother?: true
  automationRun?: true
  readBack?: true
  triggeredBy?: AutomationTriggeredBy
  origin?: AutomationTriggeredBy
  originPlace?: BotWakingPlace
}

export type BotActingTurnLookups = {
  isBotRequest: (messageId: string) => boolean
  botRequestActsFor: (messageId: string) => BotRequestActsFor | null
  conversationActsFor: readonly BotRequestAsker[]
  automationPlace?: (run?: AutomationRunMessage) => BotWakingPlace | null
  conversationWorkspaceId: string | null
  personName?: (accountId: string) => string | null
  bot?: Pick<Bot, 'shares'> | null
}

export type BotRequestActsFor = {
  askers: BotRequestAsker[]
  askedBy?: BotRequestAsker[]
  origin?: AutomationTriggeredBy
  originPlace?: BotWakingPlace
  wantsNothing?: true
}

function turnWindows(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  newestTurns: number | null
): AgentJournalRenderItem[][] {
  const records = items.flatMap((item, index) => (isRootTurnRecord(item) ? [index] : []))
  const floor = newestTurns === null ? 0 : (records.at(-newestTurns) ?? 0)
  const turns = records.filter((index) => index >= floor).map((index) => items[index]!)
  if (turns.length === 0) {
    return newestTurns === null
      ? items
          .filter(isRootUserMessage)
          .map((message) => [message])
          .toReversed()
      : []
  }
  return turnMessages(items, submissions, turns.toReversed())
}

export function readBotActingTurn(
  items: readonly AgentJournalRenderItem[],
  lookups: BotActingTurnLookups,
  submissions: readonly AgentJournalSubmission[] = []
): BotActingTurn {
  return readBotActingTurnWithin(items, lookups, submissions, null)!
}

export function readBotActingTurnWithin(
  items: readonly AgentJournalRenderItem[],
  lookups: BotActingTurnLookups,
  submissions: readonly AgentJournalSubmission[],
  newestTurns: number | null
): BotActingTurn | null {
  const sends = personSendsOf(submissions)
  for (const [index, window] of turnWindows(items, submissions, newestTurns).entries()) {
    const turn = readTurnWindow(window, index, lookups, sends)
    if (turn) {
      return turn
    }
  }
  if (newestTurns !== null) {
    return null
  }
  return {
    rootItemId: null,
    askers: distinctAskers(lookups.conversationActsFor),
    askedBy: distinctAskers(lookups.conversationActsFor),
    request: null,
    actingOnRequestId: null,
    requestIds: [],
    wokenAt: null
  }
}

export function turnActsForOwner(
  turn: Pick<BotActingTurn, 'askers' | 'typedByOwner' | 'typedByAnother'>
): boolean {
  return turn.typedByAnother !== true && (turn.typedByOwner === true || actsForOwner(turn.askers))
}
