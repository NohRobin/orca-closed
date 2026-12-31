import { useState } from 'react'
import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import { formatUiCompactAge, formatUiNarrowDurationFromSeconds } from '@/i18n/relative-time-format'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { BotSidebarZone } from '../../../../shared/bots/bot-sidebar-zones'
import { botSidebarZoneLabel } from './BotSidebarZones'

/** Where a row is drawn, and where it belongs now; they differ while the list holds still. */
export type BotRowZone = { shown: BotSidebarZone; live: BotSidebarZone }

/** The end of a row's first line: how long it has worked, how old its line is, or, while the list
 *  holds still, what it has become. */
export function BotRowZoneEnd({
  zone,
  workingSince,
  at,
  unread,
  now
}: {
  zone: BotRowZone
  workingSince: number | null
  at: number | null
  unread: boolean
  now: number
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { shown, live } = zone
  if (live === 'working') {
    const label = botSidebarZoneLabel(t, 'working')
    const minutes = workingSince === null ? 0 : Math.floor((now - workingSince) / 60_000)
    const elapsed =
      shown !== live || workingSince === null
        ? null
        : minutes < 1
          ? t('bots.zones.justStarted', 'Just started')
          : t('bots.zones.elapsed', '{{duration}}', {
              duration: formatUiNarrowDurationFromSeconds(wholeUnits(minutes) * 60, intlLocale)
            })
    return (
      <span className="ml-auto flex shrink-0 items-center gap-1.25 text-2xs text-agent-working-text tabular-nums">
        {elapsed ? <span className="sr-only">{label}</span> : null}
        {elapsed ?? label}
        <AgentWorkingSpinner size={10} />
      </span>
    )
  }
  if (shown !== live) {
    return live === 'attention' ? (
      <span className="ml-auto shrink-0 text-2xs font-semibold text-agent-question-text">
        {botSidebarZoneLabel(t, live)}
      </span>
    ) : (
      <span className="ml-auto shrink-0 text-2xs font-semibold text-foreground">
        {t('bots.zones.finished', 'Finished')}
      </span>
    )
  }
  const dot = unread && shown === 'rest'
  return at === null && !dot ? null : (
    <span className="ml-auto flex shrink-0 items-center gap-1.25 text-2xs text-muted-foreground tabular-nums">
      {dot ? <span className="size-1.5 shrink-0 rounded-full bg-unread" aria-hidden /> : null}
      {at === null ? null : formatUiCompactAge(at, now, intlLocale)}
    </span>
  )
}

/** Whole hours or days, so 90 minutes reads "1h" and not a rounded-up "2h". */
function wholeUnits(minutes: number): number {
  const unit = minutes < 60 ? 1 : minutes < 1440 ? 60 : 1440
  return Math.floor(minutes / unit) * unit
}

/** A held row keeps the words it had: a changed line count would shift the rows under the pointer. */
export function useKeptWhile<T>(value: T, keep: boolean): T {
  const json = JSON.stringify(value)
  const [kept, setKept] = useState(json)
  if (!keep && kept !== json) {
    setKept(json)
  }
  return keep ? (JSON.parse(kept) as T) : value
}
