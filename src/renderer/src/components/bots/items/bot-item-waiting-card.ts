// Derived hover-card copy for Waiting rows with an active linked wait/automation.
import type { Translate } from '@/i18n/use-translate'

import type { BotItem, BotItemLinkView } from '../../../../../shared/bots/bot-items'

export type BotItemAutomationLink = Extract<BotItemLinkView, { kind: 'automation' }>

export type BotItemWaitingCard = {
  heading: string
  note: string | null
}

/** The active linked automation driving a Waiting row's hover card: soonest future wake first. */
export function botItemWaitingAutomation(
  item: Pick<BotItem, 'status' | 'links'>,
  now: number
): BotItemAutomationLink | null {
  if (item.status !== 'waiting') {
    return null
  }
  let best: BotItemAutomationLink | null = null
  let bestAt = Number.POSITIVE_INFINITY
  for (const link of item.links) {
    if (link.kind !== 'automation' || !link.active) {
      continue
    }
    const wakesAt = link.wakesAt
    const linkAt = wakesAt !== undefined && wakesAt > now ? wakesAt : Number.POSITIVE_INFINITY
    if (!best || linkAt < bestAt) {
      best = link
      bestAt = linkAt
    }
  }
  return best
}

function normalizeForDuplicateCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function botItemWaitingCard(
  item: Pick<BotItem, 'status' | 'links' | 'wait'>,
  now: number,
  t: Translate,
  formatTime: (at: number, now: number) => string
): BotItemWaitingCard | null {
  const link = botItemWaitingAutomation(item, now)
  if (!link) {
    return null
  }
  const what =
    link.wakesAt === undefined
      ? link.name?.trim() || t('bots.items.row.waitingOn.automation', 'automation')
      : null
  const base = what
    ? t('bots.items.row.waitingOnEvent', 'Waiting on {{what}}', { what })
    : t('bots.items.row.waitingOnReminder', 'Waiting on reminder')
  const heading =
    link.wakesAt !== undefined && link.wakesAt > now
      ? what
        ? t('bots.items.row.waitingOnUntil', 'Waiting on {{what}} · until {{when}}', {
            what,
            when: formatTime(link.wakesAt, now)
          })
        : t('bots.items.row.waitingOnReminderAt', 'Waiting on reminder · {{when}}', {
            when: formatTime(link.wakesAt, now)
          })
      : base

  const rawNote = item.wait?.text.trim() ?? ''
  if (!rawNote) {
    return { heading, note: null }
  }
  const normalizedNote = normalizeForDuplicateCheck(rawNote)
  const isDuplicate =
    normalizedNote === normalizeForDuplicateCheck(heading) ||
    normalizedNote === normalizeForDuplicateCheck(base)
  return { heading, note: isDuplicate ? null : rawNote }
}
