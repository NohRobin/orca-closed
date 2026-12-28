import { useCallback, useEffect, useRef, useState } from 'react'
import type { WikiVisit } from './reading/WikiReading'
import { isSameWikiPlace, type WikiJump, type WikiPlace } from './wiki-place'
import { wikiMapView, type WikiMapView } from './map/wiki-map-view'

type WikiReadingSpot = {
  place: WikiPlace | null
  scroll: { top: number }
  /** Shown instead of the page while set. */
  map: WikiMapView | null
  /** The map this page was opened from. */
  origin?: WikiMapView
}
let remembered: { host: string | null; spot: WikiReadingSpot } | undefined

/** Where the reader is, pages and map alike, and the way back. It outlives closing the wiki. */
export function useWikiVisits(host: string | null, home: WikiPlace | null, listed: boolean) {
  const [initial] = useState(() => (remembered?.host === host ? remembered.spot : null))
  const [spot, setSpot] = useState<WikiReadingSpot>(
    () => initial ?? { place: null, scroll: { top: 0 }, map: null }
  )
  const [visit, setVisit] = useState<WikiVisit>({})
  const history = useRef<WikiReadingSpot[]>([])
  const { scroll, map, origin } = spot
  const place = spot.place ?? home

  useEffect(() => {
    if (place || map) {
      remembered = { host, spot: { place, scroll, map, origin } }
    } else if (remembered?.host !== host || listed) {
      remembered = undefined
    }
  }, [host, listed, map, origin, place, scroll])

  const leave = useCallback((): void => {
    if (place || map) {
      history.current.push({ place, scroll: { top: scroll.top }, map, origin })
    }
  }, [map, origin, place, scroll])

  const open = useCallback(
    (next: WikiPlace, jump?: WikiJump): void => {
      if (map || !isSameWikiPlace(next, place)) {
        leave()
        setSpot({ place: next, scroll: { top: 0 }, map: null, ...(map ? { origin: map } : {}) })
      }
      setVisit({ jump: jump ?? { scrollTop: 0 } })
    },
    [leave, map, place]
  )
  const setMap = (next: WikiMapView): void => setSpot({ ...spot, map: next })
  const followMap = (path: string): void => {
    if (map) {
      leave()
      setMap(wikiMapView(map.id, path))
    }
  }
  const openMap = (id: string): void => {
    leave()
    setMap(
      origin ??
        wikiMapView(id, place?.id === id && !isSameWikiPlace(place, home) ? place.path : null)
    )
  }
  const goBack = (): void => {
    const previous = history.current.pop()
    if (previous) {
      setSpot(previous)
      setVisit({ jump: { scrollTop: previous.scroll.top } })
    }
  }
  const closeMap = (): void => {
    const previous = history.current.at(-1)
    if (previous && !previous.map && isSameWikiPlace(previous.place, place)) {
      goBack()
      return
    }
    setSpot({ ...spot, map: null })
    setVisit({ jump: { scrollTop: scroll.top } })
  }
  /** One step out of the map's selection; false when there is none left. */
  const stepOutOfMap = (): boolean => {
    if (!map?.path) {
      return false
    }
    if (map.relation) {
      setMap({ ...map, relation: null })
    } else if (history.current.at(-1)?.map) {
      goBack()
    } else {
      setMap(wikiMapView(map.id))
    }
    return true
  }
  return {
    initial,
    place,
    scroll,
    map,
    returning: Boolean(origin) && !map,
    visit,
    canGoBack: history.current.length > 0,
    open,
    goBack,
    openMap,
    setMap,
    followMap,
    closeMap,
    stepOutOfMap
  }
}
