import type React from 'react'
import { ChevronDown, MessageCircleQuestionMark } from 'lucide-react'
import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { BotSidebarZone } from '../../../../shared/bots/bot-sidebar-zones'

export function botSidebarZoneLabel(t: Translate, zone: BotSidebarZone): string {
  return zone === 'attention'
    ? t('bots.zones.attention', 'Needs you')
    : zone === 'working'
      ? t('bots.zones.working', 'Working')
      : t('bots.zones.rest', 'Other bots')
}

/** One row's slice of its area's box: rows are virtualized, so the box is drawn row by row. */
export function BotSidebarZoneSlice({
  zone,
  empty = false,
  first,
  last,
  children
}: {
  zone: BotSidebarZone
  empty?: boolean
  first: boolean
  last: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const boxed = !empty && zone !== 'rest'
  return (
    // Padding, not margin: the list measures this row's own height.
    <div className={cn(last && zone !== 'rest' && (empty ? 'pb-0.5' : 'pb-2.5'))}>
      <div
        data-bot-zone={zone}
        className={cn(
          'border-x border-transparent pr-1',
          first ? 'rounded-t-[10px] border-t' : 'pt-px',
          last && !empty && 'rounded-b-[10px] border-b pb-1',
          boxed && zone === 'working' && 'border-worktree-sidebar-border',
          boxed &&
            zone === 'attention' &&
            'border-bot-attention-border bg-bot-attention-surface [--worktree-sidebar-active:var(--bot-attention-active)]'
        )}
      >
        {children}
      </div>
    </div>
  )
}

const HEADER_CLASS =
  'flex h-7.5 w-full items-center gap-1.5 rounded-md pr-1.5 pl-2.5 text-xs font-semibold text-muted-foreground'

export function BotSidebarZoneHeader({
  zone,
  count,
  unread,
  collapsed,
  onToggle
}: {
  zone: BotSidebarZone
  count: number
  /** A folded area still says it holds an unseen result. */
  unread: boolean
  collapsed: boolean
  /** Null for an area that never folds. */
  onToggle: (() => void) | null
}): React.JSX.Element {
  const t = useTranslate()
  const empty = count === 0
  const title = (
    <>
      {zone === 'working' && !empty ? <AgentWorkingSpinner size={10} /> : null}
      <span className="min-w-0 truncate">{botSidebarZoneLabel(t, zone)}</span>
      {empty ? (
        <span className="ml-auto shrink-0 font-normal">{t('bots.zones.none', 'None')}</span>
      ) : (
        <span className="shrink-0 tabular-nums">{count}</span>
      )}
      {collapsed && unread ? (
        <span
          role="img"
          aria-label={t('bots.chats.unread', 'Unread')}
          className="size-1.5 shrink-0 rounded-full bg-unread"
        />
      ) : null}
    </>
  )
  return (
    <h3 data-bot-zone-header={zone} className="m-0">
      {onToggle && !empty ? (
        <button
          type="button"
          aria-expanded={!collapsed}
          className={cn(
            HEADER_CLASS,
            'cursor-pointer outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring focus-visible:ring-inset'
          )}
          onClick={onToggle}
        >
          <ChevronDown
            className={cn(
              'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
              collapsed && '-rotate-90'
            )}
            aria-hidden
          />
          {title}
        </button>
      ) : (
        <span
          className={cn(HEADER_CLASS, zone === 'attention' && !empty && 'text-agent-question-text')}
        >
          {zone === 'attention' ? (
            <MessageCircleQuestionMark className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <span className="size-3.5 shrink-0" />
          )}
          {title}
        </span>
      )}
    </h3>
  )
}
