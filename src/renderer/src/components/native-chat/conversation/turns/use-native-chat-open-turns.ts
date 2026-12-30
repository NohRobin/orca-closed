import { useEffectEvent, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { useShallow } from '@/store/shallow'
import { useNativeChatExpandedTurns } from '../../messages/disclosure/use-native-chat-expanded-turns'
import type { NativeChatTranscriptSlotsInput } from '../slots/native-chat-transcript-input'

// A queued turn can already own the activity line when its predecessor settles.
function hasOpenWork(viewport: HTMLElement, key: string, liveTurnKey: string | undefined): boolean {
  return (
    (key === liveTurnKey &&
      viewport.querySelector('[data-native-chat-turn-activity][data-state="open"]') != null) ||
    viewport.querySelector(
      `[data-native-chat-turn-key="${CSS.escape(key)}"] [aria-expanded="true"]:not([data-native-chat-turn-status])`
    ) != null
  )
}

/** The turns to draw open, and the reader's toggle. A turn that settles while the reader is
 *  inspecting it stays open; any other folds as usual. */
export function useNativeChatOpenTurns(
  view: {
    scrollRef: RefObject<HTMLDivElement | null>
    transcriptKey: string
    isVisible: boolean
    /** The reader left the end or is selecting text. */
    reading: boolean
  },
  turns: Pick<
    NativeChatTranscriptSlotsInput,
    'liveTurnKey' | 'turnKeys' | 'turnStatuses' | 'isWorking'
  >
): [open: ReadonlySet<string>, toggle: (turnKey: string) => void] {
  const { scrollRef, transcriptKey, isVisible, reading } = view
  const { isWorking, liveTurnKey, turnKeys, turnStatuses } = turns
  const [expanded, toggle, expandTurn] = useNativeChatExpandedTurns(transcriptKey)
  const live =
    isVisible &&
    isWorking &&
    liveTurnKey !== undefined &&
    turnStatuses.active?.workedSeconds === null &&
    !turnStatuses.completedByTurn[liveTurnKey]
      ? liveTurnKey
      : undefined
  const [watched, setWatched] = useState(() => ({
    transcriptKey,
    keys: live === undefined ? [] : [live]
  }))
  const seen = isVisible && watched.transcriptKey === transcriptKey ? watched.keys : undefined
  // A local clock update and the host may report the same completion back to back.
  const settled = useShallow(
    (keys: typeof seen) =>
      keys?.filter((key) => turnStatuses.completedByTurn[key]?.workedSeconds != null) ?? []
  )(seen)

  // Draw a just-settled turn open once more, so the effect below can see what the reader has open.
  const drawnOpen = useMemo(
    () =>
      settled.some((key) => !expanded.has(key)) ? new Set([...expanded, ...settled]) : expanded,
    [expanded, settled]
  )
  const onTurnsChanged = useEffectEvent((starting: string | undefined) => {
    // An earlier turn's host duration can arrive after the next one has started.
    const keys = seen?.filter((key) => !settled.includes(key) && turnKeys.includes(key)) ?? []
    if (starting !== undefined) {
      keys.push(starting)
    }
    const viewport = scrollRef.current
    for (const key of settled) {
      if (
        !expanded.has(key) &&
        (reading || (viewport && hasOpenWork(viewport, key, liveTurnKey)))
      ) {
        expandTurn(key)
      }
    }
    setWatched({ transcriptKey, keys })
  })
  // oxlint-disable-next-line react-doctor/no-derived-state-effect -- Why: what the reader has open is read from the drawn rows.
  useLayoutEffect(() => {
    const starting = live !== undefined && !seen?.includes(live)
    const clearing = !seen && watched.keys.length > 0
    if (starting || clearing || settled.length > 0) {
      onTurnsChanged(starting ? live : undefined)
    }
  }, [live, seen, settled, watched.keys.length])

  return [drawnOpen, toggle]
}
