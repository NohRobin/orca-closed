import React, { useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { WikiMapBackdrop } from './WikiMapBackdrop'
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  type MapLayout,
  type MapNode,
  type MapPoint
} from './wiki-map-layout'
import type { MapDirection, MapFilter, MapRelationship } from './wiki-map-relations'
import { WikiMapZoom } from './WikiMapZoom'
import { WikiMapScene, type Camera } from './WikiMapScene'

const FIT: Camera = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2, zoom: 1 }
const MAX_ZOOM = 6
/** Zooms around `anchor`, which stays where it is on screen. */
const zoomed = (camera: Camera, factor: number, anchor: MapPoint): Camera => {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, camera.zoom * factor))
  const kept = camera.zoom / zoom
  return zoom === 1
    ? FIT
    : {
        x: anchor.x + (camera.x - anchor.x) * kept,
        y: anchor.y + (camera.y - anchor.y) * kept,
        zoom
      }
}
const fitScale = (width: number, height: number): number =>
  Math.min(width / (MAP_WIDTH + 24), height / (MAP_HEIGHT + 24))

export function WikiMapChart({
  layout,
  selected,
  relations,
  selectedRelation,
  direction,
  filter,
  onPick
}: {
  layout: MapLayout
  selected: string | null
  relations: readonly MapRelationship[]
  selectedRelation: MapRelationship | undefined
  direction: MapDirection
  filter: MapFilter
  onPick: (path: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const canvas = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ start: MapPoint; camera: Camera; moved: boolean } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera>(FIT)
  const [keyboardPath, setKeyboardPath] = useState<string | null>(null)
  const fit = fitScale(size.width, size.height)
  const scale = fit * camera.zoom
  const center = { x: size.width / 2, y: size.height / 2 }
  const screen = (node: MapPoint): MapPoint => ({
    x: center.x + (node.x - camera.x) * scale,
    y: center.y + (node.y - camera.y) * scale
  })
  const focus = selected ? layout.byPath.get(selected) : undefined
  const cursor = (keyboardPath && layout.byPath.get(keyboardPath)) || focus || layout.nodes[0]

  useEffect(() => {
    const node = canvas.current
    if (!node) {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect
        setSize({ width, height })
      }
    })
    observer.observe(node)
    const wheel = (event: WheelEvent): void => {
      if (!(navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey)) {
        return
      }
      event.preventDefault()
      const { left, top, width, height } = node.getBoundingClientRect()
      const fitted = fitScale(width, height)
      setCamera((previous) =>
        zoomed(previous, event.deltaY < 0 ? 1.15 : 1 / 1.15, {
          x: previous.x + (event.clientX - left - width / 2) / (fitted * previous.zoom),
          y: previous.y + (event.clientY - top - height / 2) / (fitted * previous.zoom)
        })
      )
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      node.removeEventListener('wheel', wheel)
    }
  }, [])

  useEffect(() => {
    if (!focus || !fit) {
      return
    }
    setCamera((previous) => {
      const axis = (visible: number, coordinate: number, middle: number): number => {
        const half = Math.max(0, visible / 2 - 22) / (fit * previous.zoom)
        return Math.min(coordinate + half, Math.max(coordinate - half, middle))
      }
      const x = axis(size.width, focus.x, previous.x)
      const y = axis(size.height, focus.y, previous.y)
      return x === previous.x && y === previous.y ? previous : { ...previous, x, y }
    })
  }, [focus, fit, size.width, size.height])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (!cursor) {
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onPick(cursor.path)
      return
    }
    const movement: Record<string, MapPoint> = {
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 }
    }
    const delta = movement[event.key]
    if (!delta) {
      return
    }
    event.preventDefault()
    let nearest: MapNode | undefined
    let best = Infinity
    for (const node of layout.nodes) {
      const x = node.x - cursor.x
      const y = node.y - cursor.y
      const across = Math.abs(x * delta.y - y * delta.x)
      const along = x * delta.x + y * delta.y
      const score = along + across * 2
      if (along > 0 && score < best) {
        best = score
        nearest = node
      }
    }
    if (nearest) {
      const point = screen(nearest)
      setKeyboardPath(nearest.path)
      if (point.x < 12 || point.x > size.width - 12 || point.y < 12 || point.y > size.height - 12) {
        setCamera({ x: nearest.x, y: nearest.y, zoom: camera.zoom })
      }
    }
  }

  const pointerAt = (event: React.PointerEvent): MapPoint => {
    const { left, top } = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }
  const pickAt = (point: MapPoint): void => {
    let nearest: MapNode | undefined
    let best = 13
    for (const node of layout.nodes) {
      const location = screen(node)
      const distance = Math.hypot(location.x - point.x, location.y - point.y)
      if (distance < best) {
        best = distance
        nearest = node
      }
    }
    if (nearest) {
      setKeyboardPath(nearest.path)
      onPick(nearest.path)
    }
  }
  return (
    <div className="group/map-chart absolute inset-0">
      <div
        ref={canvas}
        role="group"
        tabIndex={0}
        data-wiki-map-chart=""
        aria-label={t(
          'wiki.map.keyboard',
          'Connection map. Use the arrow keys to move and Enter to select. The wiki list also selects pages.'
        )}
        className={cn(
          'absolute inset-0 cursor-crosshair select-none overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          camera.zoom > 1 ? 'touch-none' : 'touch-pan-y'
        )}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button === 0) {
            pointer.current = { start: pointerAt(event), camera, moved: false }
          }
        }}
        onPointerMove={(event) => {
          const drag = pointer.current
          if (!drag || camera.zoom === 1 || !scale) {
            return
          }
          const point = pointerAt(event)
          const dx = point.x - drag.start.x
          const dy = point.y - drag.start.y
          if (!drag.moved && Math.hypot(dx, dy) > 5) {
            drag.moved = true
            event.currentTarget.setPointerCapture(event.pointerId)
          }
          if (drag.moved) {
            setCamera({
              ...drag.camera,
              x: Math.min(MAP_WIDTH, Math.max(0, drag.camera.x - dx / scale)),
              y: Math.min(MAP_HEIGHT, Math.max(0, drag.camera.y - dy / scale))
            })
          }
        }}
        onPointerUp={(event) => {
          if (pointer.current && !pointer.current.moved) {
            pickAt(pointerAt(event))
          }
          pointer.current = null
        }}
        onPointerCancel={() => {
          pointer.current = null
        }}
        onPointerLeave={() => {
          if (!pointer.current?.moved) {
            pointer.current = null
          }
        }}
      >
        <span className="sr-only" aria-live="polite">
          {keyboardPath ? cursor?.title : null}
        </span>
        {scale > 0 ? (
          <WikiMapScene
            layout={layout}
            size={size}
            scale={scale}
            camera={camera}
            screen={screen}
            focus={focus}
            cursor={cursor}
            relations={relations}
            selectedRelation={selectedRelation}
            direction={direction}
            filter={filter}
          />
        ) : null}
      </div>
      {camera.zoom > 1 && scale > 0 ? (
        <svg
          aria-hidden
          className="pointer-events-none absolute top-2 left-2 h-16 w-24 rounded-md border bg-background"
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        >
          <WikiMapBackdrop plain />
          <rect
            x={camera.x - center.x / scale}
            y={camera.y - center.y / scale}
            width={size.width / scale}
            height={size.height / scale}
            fill="none"
            stroke="var(--foreground)"
            strokeWidth={12}
          />
        </svg>
      ) : null}
      <WikiMapZoom
        canZoomOut={camera.zoom > 1}
        canZoomIn={camera.zoom < MAX_ZOOM}
        onZoom={(factor) => setCamera((previous) => zoomed(previous, factor, focus ?? previous))}
        onFit={() => setCamera(FIT)}
      />
    </div>
  )
}
