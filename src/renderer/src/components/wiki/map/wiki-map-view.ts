import type { WikiPlace } from '../wiki-place'
import type { MapDirection, MapFilter } from './wiki-map-relations'

/** What the map of one wiki shows: the selected page, and the connection whose evidence is open. */
export type WikiMapView = {
  id: string
  path: string | null
  relation: string | null
  direction: MapDirection
  filter: MapFilter
}

export const wikiMapView = (id: string, path: string | null = null): WikiMapView => ({
  id,
  path,
  relation: null,
  direction: 'outgoing',
  filter: 'all'
})

export const mapViewPlace = (view: WikiMapView | null): WikiPlace | null =>
  view?.path ? { id: view.id, path: view.path } : null
