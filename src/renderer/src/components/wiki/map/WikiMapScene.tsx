import React, { memo, useId } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { WikiMapBackdrop } from './WikiMapBackdrop'
import { regionTone, type MapLayout, type MapNode, type MapPoint } from './wiki-map-layout'
import type { MapDirection, MapFilter, MapRelationship } from './wiki-map-relations'
import {
  isFree,
  LABEL_HEIGHT,
  labelWidth,
  mapWire,
  placeLabel,
  wirePath,
  wirePoints,
  type LabelBox,
  type Wire
} from './wiki-map-wires'

export type Camera = MapPoint & { zoom: number }
export const MAX_WIRES = 40
const shortName = (title: string, max: number): string => {
  const name = title.split('/').at(-1) || title
  return name.length > max ? `${name.slice(0, max - 1)}…` : name
}
const glyphOf = ({ outgoing, incoming }: MapRelationship): string =>
  outgoing && incoming ? '⇄' : outgoing ? '→' : incoming ? '←' : '≈'

const MapPages = memo(function MapPages({ layout }: { layout: MapLayout }) {
  return (
    <>
      <path d={layout.edges} fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.13} />
      {layout.nodes.map(({ x, y, region, degree, radius, path }) => (
        <circle
          key={path}
          cx={x}
          cy={y}
          r={radius}
          fill={degree > 0 ? regionTone(region) : 'var(--background)'}
          stroke={regionTone(region)}
          opacity={0.65}
        />
      ))}
    </>
  )
})

/** Draws the map; the chart around it owns the camera and the input. */
export function WikiMapScene({
  layout,
  size,
  scale,
  camera,
  screen,
  focus,
  cursor,
  relations,
  selectedRelation,
  direction,
  filter
}: {
  layout: MapLayout
  size: { width: number; height: number }
  scale: number
  camera: Camera
  screen: (point: MapPoint) => MapPoint
  focus: MapNode | undefined
  cursor: MapNode | undefined
  relations: readonly MapRelationship[]
  selectedRelation: MapRelationship | undefined
  direction: MapDirection
  filter: MapFilter
}): React.JSX.Element {
  const t = useTranslate()
  const marker = useId()
  const center = { x: size.width / 2, y: size.height / 2 }
  const focusPoint = focus && screen(focus)
  const cursorPoint = cursor && screen(cursor)
  const shown = focusPoint
    ? relations.flatMap((one, index) => {
        const node = layout.byPath.get(one.path)
        const emphasized = one === selectedRelation
        return node && (index < MAX_WIRES || emphasized)
          ? [{ one, at: screen(node), emphasized }]
          : []
      })
    : []
  const wiresOf = (one: MapRelationship, at: MapPoint, drawn: MapFilter): Wire[] =>
    focusPoint
      ? [
          ...(one.outgoing && drawn !== 'incoming' ? [mapWire(focusPoint, at)] : []),
          ...(one.incoming && drawn !== 'outgoing' ? [mapWire(at, focusPoint)] : []),
          ...(!one.outgoing && !one.incoming ? [mapWire(focusPoint, at)] : [])
        ]
      : []
  const picked = shown.find(({ emphasized }) => emphasized)
  const pickedWires = picked ? wiresOf(picked.one, picked.at, direction) : []

  const labels: React.ReactNode[] = []
  const taken: LabelBox[] = [{ left: 0, top: size.height - 48, width: 116, height: 48 }]
  if (camera.zoom > 1) {
    taken.push({ left: 0, top: 0, width: 108, height: 76 })
  }
  const clear = pickedWires.flatMap(wirePoints)
  const dots = [...(focusPoint ? [focusPoint] : []), ...shown.map(({ at }) => at)]
  const add = (key: string, text: string, at: MapPoint, strong: boolean): void => {
    const box = placeLabel(at, labelWidth(text), size, taken, dots, clear, strong)
    if (box) {
      taken.push(box)
      labels.push(
        <g
          key={key}
          data-wiki-map-label={strong ? 'strong' : 'page'}
          opacity={picked && !strong ? 0.55 : 1}
        >
          {strong ? (
            <line
              x1={at.x}
              y1={at.y}
              x2={Math.max(box.left, Math.min(at.x, box.left + box.width))}
              y2={Math.max(box.top, Math.min(at.y, box.top + LABEL_HEIGHT))}
              stroke="var(--foreground)"
              strokeWidth={1}
              strokeDasharray="1 2"
            />
          ) : null}
          <rect
            x={box.left}
            y={box.top}
            width={box.width}
            height={LABEL_HEIGHT}
            rx={4}
            fill="var(--background)"
            fillOpacity={0.9}
          />
          <text
            x={box.left + box.width / 2}
            y={box.top + 14}
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize={12}
            fontWeight={strong ? 600 : 400}
          >
            {text}
          </text>
        </g>
      )
    }
  }
  if (picked) {
    const { one, at } = picked
    const glyph = one.outgoing || one.incoming ? (direction === 'outgoing' ? '→' : '←') : '≈'
    add(one.path, `${glyph} ${shortName(one.title, 20)}`, at, true)
  }
  if (focus && focusPoint) {
    add(focus.path, shortName(focus.title, 20), focusPoint, true)
  }
  for (const { one, at, emphasized } of shown) {
    if (!emphasized) {
      add(one.path, `${glyphOf(one)} ${shortName(one.title, 16)}`, at, false)
    }
  }
  for (const { region, title, count, x, y } of layout.regions) {
    const name = shortName(title ?? t('wiki.map.others', 'Others'), 20)
    const total = t('wiki.map.pageCount', '{{count}} pages', { count })
    const width = Math.max(labelWidth(name), labelWidth(total))
    const at = screen({ x, y })
    const box = { left: at.x - width / 2, top: at.y - 18, width, height: 36 }
    if (!focus || isFree(box, taken, [...dots, ...clear])) {
      labels.push(
        <text
          key={`region-${region}`}
          x={at.x}
          y={at.y}
          textAnchor="middle"
          fill="var(--muted-foreground)"
          fontSize={12}
          fontWeight={600}
          stroke="var(--background)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {name}
          <tspan x={at.x} dy={15} fontSize={11} fontWeight={400}>
            {total}
          </tspan>
        </text>
      )
    }
  }

  const drawWire = (
    wire: Wire,
    key: string,
    estimate: boolean,
    strong: boolean
  ): React.ReactNode => (
    <path
      key={key}
      data-wiki-map-edge={strong ? direction : 'page'}
      data-wiki-map-estimate={estimate || undefined}
      d={wirePath(wire)}
      fill="none"
      stroke={strong ? 'var(--foreground)' : 'var(--muted-foreground)'}
      opacity={strong ? 1 : picked ? 0.3 : 0.65}
      strokeWidth={strong ? 2.5 : 1.35}
      strokeDasharray={estimate ? '4 4' : undefined}
      markerEnd={estimate ? undefined : `url(#${marker})`}
    />
  )

  return (
    <svg className="pointer-events-none size-full" aria-hidden="true">
      <defs>
        <marker
          id={marker}
          markerWidth={10}
          markerHeight={10}
          markerUnits="userSpaceOnUse"
          refX={9}
          refY={5}
          orient="auto"
        >
          <path d="M1 1L9 5L1 9Z" fill="context-stroke" />
        </marker>
      </defs>
      <g
        transform={`translate(${center.x} ${center.y}) scale(${scale}) translate(${-camera.x} ${-camera.y})`}
        opacity={focus ? 0.6 : 1}
      >
        <WikiMapBackdrop />
        <MapPages layout={layout} />
      </g>
      {shown.map(({ one, at, emphasized }) =>
        emphasized
          ? null
          : wiresOf(one, at, filter).map((wire, index) =>
              drawWire(wire, `${one.path}-${index}`, !one.outgoing && !one.incoming, false)
            )
      )}
      {shown.map(({ one, at, emphasized }) => (
        <circle
          key={one.path}
          cx={at.x}
          cy={at.y}
          r={emphasized ? 6 : 4}
          fillOpacity={picked && !emphasized ? 0.35 : 1}
          fill="var(--foreground)"
          stroke="var(--background)"
          strokeWidth={2}
        />
      ))}
      {labels}
      {/* After the labels, so nothing covers the selected arrow. */}
      {picked
        ? pickedWires.map((wire, index) =>
            drawWire(wire, `picked-${index}`, !picked.one.outgoing && !picked.one.incoming, true)
          )
        : null}
      {focusPoint ? (
        <circle
          cx={focusPoint.x}
          cy={focusPoint.y}
          r={7}
          fill="var(--foreground)"
          stroke="var(--background)"
          strokeWidth={2}
        />
      ) : null}
      {cursorPoint ? (
        <circle
          cx={cursorPoint.x}
          cy={cursorPoint.y}
          r={10}
          className="opacity-0 group-focus-within/map-chart:opacity-100"
          fill="none"
          stroke="var(--ring)"
          strokeWidth={2}
        />
      ) : null}
    </svg>
  )
}
