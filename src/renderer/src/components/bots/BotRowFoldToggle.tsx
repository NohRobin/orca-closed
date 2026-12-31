import type React from 'react'
import { useId } from 'react'
import { ChevronDown } from 'lucide-react'
import StatusIndicator from '@/components/sidebar/workspace-card/surface/StatusIndicator'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import {
  botFoldLiveStatus,
  type BotWorkspaceLiveCounts
} from '../../../../shared/bots/bot-sidebar-workspaces'
import { FOLD_TOGGLE_CLASS } from './BotChatRowControls'

export type BotRowFold = {
  folded: boolean
  total: number
  counts: BotWorkspaceLiveCounts
  onToggle: () => void
}

export function BotRowFoldToggle({
  botName,
  fold,
  zoned,
  working
}: {
  botName: string
  fold: BotRowFold
  /** Its area says what it is doing, so only a failure still shows here, on a slimmer strip. */
  zoned: boolean
  /** The bot itself is working: the row's working mark sits here, on the strip. */
  working: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const statusId = useId()
  const { folded, counts } = fold
  const live = folded ? botFoldLiveStatus(counts) : null
  // One mark: a folded workspace's ask outranks the bot's own work, which outranks the rest.
  const mark = zoned
    ? folded && counts.failed > 0
      ? 'failed'
      : null
    : live === 'permission'
      ? live
      : working
        ? 'working'
        : live
  const label = folded
    ? t('bots.chats.unfold', 'Unfold {{name}}', { name: botName })
    : t('bots.chats.fold', 'Fold {{name}}', { name: botName })
  return (
    // The row's whole right edge, top to bottom, so it is easy to hit; a folded summary widens it
    // leftward.
    <button
      type="button"
      className={cn(
        FOLD_TOGGLE_CLASS,
        // Negative margins cancel the row's padding so the strip spans its full height and right
        // edge; the row's rounded overflow clips its corners.
        '-mt-1.25 -mr-1.5 -mb-1.25 min-w-10 gap-0.5 self-stretch rounded-none px-1.5 text-xs tabular-nums',
        'focus-visible:ring-2 focus-visible:ring-inset',
        zoned && 'min-w-6 px-1',
        // A narrow row keeps more width for the name and time where a pointer can hover: a compact
        // strip, still a 24px target, whose size never changes, so hover and focus never move the
        // row's text. Touch keeps the full strip.
        'can-hover:pointer-fine:@max-[15rem]/bot-row:min-w-6 can-hover:pointer-fine:@max-[15rem]/bot-row:px-1'
      )}
      aria-label={label}
      aria-describedby={mark === 'working' ? statusId : undefined}
      aria-expanded={!folded}
      onClick={(event) => {
        event.stopPropagation()
        fold.onToggle()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {/* Folded, only its most urgent live workspace's status: a bare count of every workspace it
          ever made said nothing at a glance. Folded or not, the bot's own work shows here too. */}
      {mark === 'working' ? (
        <span id={statusId} className="sr-only">
          {getWorktreeStatusLabel(mark)}
        </span>
      ) : null}
      {mark ? (
        <span className="flex items-center">
          <StatusIndicator status={mark} showTooltip={false} />
        </span>
      ) : null}
      <span className="flex size-4 items-center justify-center">
        <ChevronDown
          className={cn(
            'size-3.5 transition-transform',
            folded
              ? '-rotate-90'
              : "can-hover:opacity-0 group-hover/bot-row:opacity-100 [[class~='group/bot-row']:has(:focus-visible)_&]:opacity-100"
          )}
        />
      </span>
    </button>
  )
}
