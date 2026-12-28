import { useCallback, useEffect, useRef, useState } from 'react'
import type { WikiVisit } from './reading/WikiReading'
import { isSameWikiPlace, type WikiJump, type WikiPlace } from './wiki-place'

type WikiReadingSpot = { place: WikiPlace | null; scroll: { top: number } }
let remembered: { host: string | null; spot: WikiReadingSpot } | undefined

/** Where the reader is and the way back. It outlives closing the wiki. */
export function useWikiVisits(host: string | null, home: WikiPlace | null, listed: boolean) {
  const [initial] = useState(() => (remembered?.host === host ? remembered.spot : null))
  const [spot, setSpot] = useState<WikiReadingSpot>(
    () => initial ?? { place: null, scroll: { top: 0 } }
  )
  const [visit, setVisit] = useState<WikiVisit>({})
  const history = useRef<WikiReadingSpot[]>([])
  const { scroll } = spot
  const place = spot.place ?? home

  useEffect(() => {
    if (place) {
      remembered = { host, spot: { place, scroll } }
    } else if (remembered?.host !== host || listed) {
      remembered = undefined
    }
  }, [host, listed, place, scroll])

  const open = useCallback(
    (next: WikiPlace, jump?: WikiJump): void => {
      if (!isSameWikiPlace(next, place)) {
        if (place) {
          history.current.push({ place, scroll: { top: scroll.top } })
        }
        setSpot({ place: next, scroll: { top: 0 } })
      }
      setVisit({ jump: jump ?? { scrollTop: 0 } })
    },
    [place, scroll]
  )
  const goBack = (): void => {
    const previous = history.current.pop()
    if (previous) {
      setSpot(previous)
      setVisit({ jump: { scrollTop: previous.scroll.top } })
    }
  }
  return { initial, place, scroll, visit, canGoBack: history.current.length > 0, open, goBack }
}
