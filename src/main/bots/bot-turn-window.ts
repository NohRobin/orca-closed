import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  OWNER_ACTS_FOR,
  distinctAskers,
  type AutomationTriggeredBy,
  type BotRequestAsker
} from '../../shared/bots/bot-acts-for'
import { runActsFor } from '../../shared/bots/bot-home-of'
import type { BotActingTurn, BotActingTurnLookups, BotWakingPlace } from './bot-request-asker'
import { requestTurnAskedBy } from './bot-request-askers-of'
import { originOf, requestsOriginPlace } from './bot-request-origin-place'
import { requestTextOf } from './bot-request-text'
import {
  botMessageTypist,
  typedInOrcaByOwner,
  typedOnAnotherDevice,
  type PersonSends
} from './bot-typed-in-orca'

const noName = (): null => null

type ItemReading =
  | { kind: 'asker'; asker: BotRequestAsker; wokenAt?: BotWakingPlace | null }
  | {
      kind: 'conversation'
      wokenAt?: BotWakingPlace | null
      triggeredBy?: AutomationTriggeredBy
      run?: { home?: string }
    }
  | { kind: 'request'; messageIds: string[] }
  | { kind: 'agent' }

export function botRequestIdsOf(
  body: AgentJournalItemBody,
  isBotRequest: (messageId: string) => boolean
): string[] {
  const mail = body.kind === 'message' ? body.from?.orchestration : undefined
  return mail?.message === 'mail-notice'
    ? mail.messages.map((message) => message.messageId).filter(isBotRequest)
    : []
}

function readItem(body: AgentJournalItemBody, lookups: BotActingTurnLookups): ItemReading {
  if (body.kind !== 'message') {
    return { kind: 'agent' }
  }
  if (body.from) {
    const messageIds = botRequestIdsOf(body, lookups.isBotRequest)
    return messageIds.length > 0 ? { kind: 'request', messageIds } : { kind: 'agent' }
  }
  const wokenAt = body.memorySource
    ? (lookups.automationPlace?.(body.automationRun) ?? null)
    : undefined
  const typist =
    body.memorySource || !lookups.bot?.shares?.length
      ? null
      : botMessageTypist(lookups.bot, body.typedBy)
  if (typist && typist !== 'owner') {
    return { kind: 'asker', asker: typist }
  }
  return {
    kind: 'conversation',
    ...(wokenAt !== undefined ? { wokenAt } : {}),
    ...(body.memorySource && body.triggeredBy ? { triggeredBy: body.triggeredBy } : {}),
    ...(body.automationRun
      ? { run: body.automationRun.home ? { home: body.automationRun.home } : {} }
      : {})
  }
}

export function readTurnWindow(
  window: readonly AgentJournalRenderItem[],
  index: number,
  lookups: BotActingTurnLookups,
  sends: PersonSends
): BotActingTurn | null {
  const readings = window.map((item) => ({ item, reading: readItem(item.body, lookups) }))
  const typedByAnother = window.some(typedOnAnotherDevice)
  const requestIds = readings.flatMap((entry) =>
    entry.reading.kind === 'request' ? entry.reading.messageIds : []
  )
  const first = readings.find((entry) => entry.reading.kind === 'request')
  if (first) {
    const records = requestIds.map((messageId) => lookups.botRequestActsFor(messageId))
    const origin = records.find((record) => record?.origin)?.origin
    const originPlace = requestsOriginPlace(
      records.filter((record) => !record?.wantsNothing).map((record) => record?.originPlace),
      index > 0 ||
        readings.some(
          (entry) => entry.reading.kind === 'asker' || entry.reading.kind === 'conversation'
        )
    )
    const fromRequests = records.flatMap((record): BotRequestAsker[] =>
      record && record.askers.length > 0 ? record.askers : [{ kind: 'unknown' }]
    )
    const stamped = readings.flatMap((entry) =>
      entry.reading.kind === 'asker' ? [entry.reading.asker] : []
    )
    const teammateRuns = readings.flatMap((entry) =>
      entry.reading.kind === 'conversation' && entry.reading.run?.home
        ? runActsFor(entry.reading.run, lookups.personName ?? noName)
        : []
    )
    return {
      rootItemId: first.item.itemId,
      askers: distinctAskers([
        ...lookups.conversationActsFor,
        ...fromRequests,
        ...stamped,
        ...teammateRuns
      ]),
      askedBy: requestTurnAskedBy(records, window, sends, typedByAnother),
      request: null,
      actingOnRequestId: requestIds[0] ?? null,
      requestIds,
      wokenAt: null,
      ...(typedByAnother ? { typedByAnother: true as const } : {}),
      ...(index > 0 ? { readBack: true as const } : {}),
      ...(origin ? { origin } : {}),
      ...(originPlace ? { originPlace } : {})
    }
  }
  const openers = readings.flatMap((entry) =>
    entry.reading.kind === 'asker' || entry.reading.kind === 'conversation'
      ? [{ item: entry.item, reading: entry.reading }]
      : []
  )
  const opener = openers[0]
  if (opener) {
    const stamped = openers.flatMap((entry): BotRequestAsker[] =>
      entry.reading.kind === 'asker' ? [entry.reading.asker] : []
    )
    const [origin] = openers.flatMap((entry) =>
      entry.reading.kind === 'conversation' && entry.reading.triggeredBy
        ? [entry.reading.triggeredBy]
        : []
    )
    const personName = lookups.personName ?? noName
    const conversational = openers.flatMap((entry): readonly BotRequestAsker[] =>
      entry.reading.kind !== 'conversation'
        ? []
        : entry.reading.run
          ? runActsFor(entry.reading.run, personName)
          : lookups.conversationActsFor
    )
    const ran = openers.some((entry) => entry.reading.kind === 'conversation' && entry.reading.run)
    const typedByOwner = index === 0 && window.every((item) => typedInOrcaByOwner(item, sends))
    const askedBy = openers.flatMap((entry): readonly BotRequestAsker[] =>
      entry.reading.kind === 'asker'
        ? [entry.reading.asker]
        : entry.reading.kind === 'conversation' && entry.reading.run
          ? runActsFor(entry.reading.run, personName)
          : entry.item.body.kind === 'message' && entry.item.body.memorySource
            ? lookups.conversationActsFor
            : typedOnAnotherDevice(entry.item)
              ? [{ kind: 'unknown' }]
              : OWNER_ACTS_FOR
    )
    return {
      rootItemId: opener.item.itemId,
      askers: distinctAskers([
        ...(conversational.length > 0 ? conversational : lookups.conversationActsFor),
        ...stamped
      ]),
      askedBy: distinctAskers(askedBy),
      request: requestTextOf(opener.item.body),
      actingOnRequestId: null,
      requestIds: [],
      wokenAt: opener.reading.wokenAt ?? null,
      ...(index === 0 ? originOf(openers.map((entry) => entry.reading.wokenAt ?? undefined)) : {}),
      ...(typedByOwner ? { typedByOwner: true as const } : {}),
      ...(typedByAnother ? { typedByAnother: true as const } : {}),
      ...(ran ? { automationRun: true as const } : {}),
      ...(index > 0 ? { readBack: true as const } : {}),
      ...(opener.reading.kind === 'conversation' && opener.reading.triggeredBy
        ? { triggeredBy: opener.reading.triggeredBy }
        : {}),
      ...(origin ? { origin } : {})
    }
  }
  return null
}
