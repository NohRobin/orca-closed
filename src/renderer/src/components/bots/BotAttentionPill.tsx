import { useEffect, useState, type RefObject } from 'react'
import { MessageCircleQuestionMark } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

/** Beside the Bots title while bots that need the owner are scrolled away or not moved up yet. */
export function BotAttentionPill({
  count,
  held,
  listRef
}: {
  count: number
  held: boolean
  listRef: RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const t = useTranslate()
  const [away, setAway] = useState(false)
  useEffect(() => {
    const list = listRef.current
    if (!list || count === 0) {
      return
    }
    let frame: number | null = null
    const read = (): void => {
      frame = null
      const { top, bottom } = list.getBoundingClientRect()
      // Rows far from view aren't mounted, which is out of view too.
      const visible = [
        ...list.querySelectorAll('[data-bot-zone="attention"] [data-bot-sidebar-entry]')
      ].some((row) => {
        const box = row.getBoundingClientRect()
        return box.bottom > top && box.top < bottom
      })
      setAway(!visible)
    }
    const schedule = (): void => {
      frame ??= requestAnimationFrame(read)
    }
    schedule()
    list.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(list)
    return () => {
      list.removeEventListener('scroll', schedule)
      resize.disconnect()
      if (frame !== null) {
        cancelAnimationFrame(frame)
      }
    }
  }, [count, held, listRef])
  if (count === 0 || !(held || away)) {
    return null
  }
  const label = t('bots.zones.showAttention', 'Show {{count}} that need you', {
    count,
    defaultValue_one: 'Show {{count}} that needs you'
  })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="relative flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-agent-question/15 px-1.5 text-2xs font-semibold text-agent-question-text tabular-nums outline-none hover:bg-agent-question/25 focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          onClick={() => listRef.current?.scrollTo({ top: 0 })}
        >
          <MessageCircleQuestionMark className="size-3" aria-hidden />
          {count}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}
