import { useCallback, useEffect, useState } from 'react'
import type { WikiVisit } from './reading/WikiReading'
import { isSameWikiPlace, type WikiJump, type WikiPlace, type WikiScroll } from './wiki-place'

type WikiReadingSpot = { place: WikiPlace | null; scroll: WikiScroll }
type WikiReadings = {
  host: string | null
  spot: WikiReadingSpot
  history: WikiReadingSpot[]
  request?: number
}

/** A page a chat cites; `request` tells a new click on the panel's link from one already shown. */
export type WikiCitedPlace = WikiPlace & { offset?: number; request?: number }

const PAGE = 'page'
const remembered = new Map<string, WikiReadings>()

const citedJump = ({ offset }: WikiCitedPlace): WikiJump | undefined =>
  offset ? { offset } : undefined

/** Where the reader is and the way back. It outlives closing the wiki; a panel keeps the way back too. */
export function useWikiVisits(
  host: string | null,
  home: WikiPlace | null,
  listed: boolean,
  citation?: WikiCitedPlace,
  panelWorkspaceId?: string
) {
  const inPanel = panelWorkspaceId !== undefined
  const reader = inPanel ? JSON.stringify([panelWorkspaceId, host]) : PAGE
  const [saved] = useState(() => {
    const readings = remembered.get(reader)
    return readings?.host === host ? readings : undefined
  })
  const [initial] = useState<WikiReadingSpot | null>(() =>
    citation && !inPanel ? { place: citation, scroll: { top: 0 } } : (saved?.spot ?? null)
  )
  const [spot, setSpot] = useState<WikiReadingSpot>(
    () => initial ?? { place: null, scroll: { top: 0 } }
  )
  const [visit, setVisit] = useState<WikiVisit>(() =>
    citation && !inPanel ? { jump: citedJump(citation) } : {}
  )
  const [history, setHistory] = useState<WikiReadingSpot[]>(
    () => (inPanel ? saved?.history : undefined) ?? []
  )
  const [request, setRequest] = useState(saved?.request)
  const { scroll } = spot
  const place = spot.place ?? home

  useEffect(() => {
    if (place) {
      remembered.set(reader, { host, spot: { place, scroll }, history, request })
    } else if (remembered.get(reader)?.host !== host || listed) {
      remembered.delete(reader)
    }
  }, [history, host, listed, place, reader, request, scroll])

  const open = useCallback(
    (next: WikiPlace, jump?: WikiJump): void => {
      if (!isSameWikiPlace(next, place)) {
        if (place) {
          const left = { place, scroll: { top: scroll.top } }
          setHistory((spots) => [...spots, left])
        }
        setSpot({ place: { id: next.id, path: next.path }, scroll: { top: 0 } })
      }
      setVisit({ jump: jump ?? { scrollTop: 0 } })
    },
    [place, scroll]
  )
  if (inPanel && citation?.request !== undefined && citation.request !== request) {
    setRequest(citation.request)
    open(citation, citedJump(citation))
  }
  const goBack = (): void => {
    const previous = history.at(-1)
    if (previous) {
      setHistory(history.slice(0, -1))
      setSpot(previous)
      setVisit({ jump: { scrollTop: previous.scroll.top } })
    }
  }
  return { initial, place, scroll, visit, canGoBack: history.length > 0, open, goBack }
}
