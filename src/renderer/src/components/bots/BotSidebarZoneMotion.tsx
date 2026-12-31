import { Component, type ReactNode, type RefObject } from 'react'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'

const SLIDE_MS = 200
const HIGHLIGHT_MS = 1400
const ROW = '[data-bot-sidebar-entry]'

type RowPlace = { top: number; zone: string | undefined }
type Snapshot = ReadonlyMap<string, RowPlace>

function readRows(list: HTMLElement): Map<string, RowPlace & { row: HTMLElement }> {
  const origin = list.getBoundingClientRect().top
  return new Map(
    [...list.querySelectorAll<HTMLElement>(ROW)].map((row) => [
      row.dataset.botSidebarEntry ?? '',
      {
        row,
        top: row.getBoundingClientRect().top - origin,
        zone: row.closest<HTMLElement>('[data-bot-zone]')?.dataset.botZone
      }
    ])
  )
}

/** When rows change area: keeps a scrolled list where it was, then slides rows to their new places.
 *  A class, because only getSnapshotBeforeUpdate can read the old places before React moves them. */
export class BotSidebarZoneMotion extends Component<{
  layoutKey: string
  listRef: RefObject<HTMLElement | null>
  children: ReactNode
}> {
  override getSnapshotBeforeUpdate(prev: Readonly<{ layoutKey: string }>): Snapshot | null {
    const list = this.props.listRef.current
    return list && prev.layoutKey !== this.props.layoutKey && list.clientHeight > 0
      ? readRows(list)
      : null
  }

  override componentDidUpdate(_props: unknown, _state: unknown, before: Snapshot | null): void {
    const list = this.props.listRef.current
    if (!before || !list) {
      return
    }
    if (list.scrollTop > 0) {
      const now = readRows(list)
      const anchor = [...before]
        .sort(([, a], [, b]) => a.top - b.top)
        .find(([id, { top, zone }]) => top >= 0 && now.get(id)?.zone === zone)
      if (anchor) {
        list.scrollTop += now.get(anchor[0])!.top - anchor[1].top
      }
    }
    if (document.hidden) {
      return
    }
    const still =
      readPrefersReducedMotion() || document.documentElement.dataset.reduceEffects !== undefined
    const slides: Animation[] = []
    for (const [id, { row, top, zone }] of readRows(list)) {
      const old = before.get(id)
      if (!old) {
        continue
      }
      if (!still && Math.abs(old.top - top) > 0.5) {
        slides.push(
          row.animate([{ transform: `translateY(${old.top - top}px)` }, { transform: 'none' }], {
            duration: SLIDE_MS,
            easing: 'ease-out'
          })
        )
      }
      if (old.zone !== zone) {
        row.querySelector('[data-worktree-card-surface]')?.animate(
          [
            {
              backgroundColor:
                'color-mix(in srgb, var(--worktree-sidebar-foreground) 14%, transparent)'
            },
            {}
          ],
          { duration: HIGHLIGHT_MS, easing: 'ease-out' }
        )
      }
    }
    if (slides.length > 0) {
      // A click must not land on a row still sliding past.
      list.style.pointerEvents = 'none'
      void Promise.allSettled(slides.map((slide) => slide.finished)).then(() => {
        list.style.pointerEvents = ''
      })
    }
  }

  override render(): ReactNode {
    return this.props.children
  }
}
