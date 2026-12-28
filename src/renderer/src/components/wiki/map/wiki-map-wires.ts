import type { MapPoint } from './wiki-map-layout'

export type Wire = { start: MapPoint; control: MapPoint; end: MapPoint }
export type LabelBox = { left: number; top: number; width: number; height: number }

/** Arrowheads end outside the dots, and close dots get a curve with room for an arrow. */
export function mapWire(from: MapPoint, to: MapPoint): Wire {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy) || 1
  const curve = Math.max(12, 41 - distance * 0.45)
  const control = {
    x: (from.x + to.x) / 2 - (dy / distance) * curve,
    y: (from.y + to.y) / 2 + (dx / distance) * curve
  }
  const inset = (node: MapPoint, radius: number): MapPoint => {
    const scale = radius / Math.hypot(control.x - node.x, control.y - node.y)
    return { x: node.x + (control.x - node.x) * scale, y: node.y + (control.y - node.y) * scale }
  }
  return { start: inset(from, 8), control, end: inset(to, 10) }
}

export const wirePath = ({ start, control, end }: Wire): string =>
  `M${start.x},${start.y}Q${control.x},${control.y} ${end.x},${end.y}`

export function wirePoints({ start, control, end }: Wire): MapPoint[] {
  return Array.from({ length: 13 }, (_, step) => {
    const t = step / 12
    const u = 1 - t
    return {
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y
    }
  })
}

export const LABEL_HEIGHT = 20

/** Close enough without measuring: a Hangul letter is about as wide as the font is tall. */
export function labelWidth(text: string): number {
  let width = 10
  for (const letter of text) {
    width += letter > '\u2e80' ? 12 : 6.6
  }
  return width
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height

const touches = ({ left, top, width, height }: LabelBox, { x, y }: MapPoint): boolean =>
  x > left - 5 && x < left + width + 5 && y > top - 5 && y < top + height + 5

export const isFree = (
  box: LabelBox,
  taken: readonly LabelBox[],
  points: readonly MapPoint[]
): boolean =>
  !taken.some((other) => overlaps(box, other)) && !points.some((point) => touches(box, point))

/**
 * A free spot beside a dot, or null. A `required` label always gets the least crowded spot, and
 * covering the selected arrow (`clear`) counts most.
 */
export function placeLabel(
  at: MapPoint,
  width: number,
  bounds: { width: number; height: number },
  taken: readonly LabelBox[],
  dots: readonly MapPoint[],
  clear: readonly MapPoint[],
  required: boolean
): LabelBox | null {
  let best: LabelBox | null = null
  let bestCost = required ? Infinity : 1
  for (const gap of required ? [12, 26, 44, 66] : [12]) {
    for (const [sideX, sideY] of [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1]
    ] as const) {
      const box = {
        left:
          at.x + sideX * (sideY ? gap * 0.7 : gap) - (sideX < 0 ? width : sideX ? 0 : width / 2),
        top: at.y + sideY * gap - LABEL_HEIGHT * (sideY < 0 ? 1 : sideY ? 0 : 0.5),
        width,
        height: LABEL_HEIGHT
      }
      const outside =
        box.left < 2 ||
        box.top < 2 ||
        box.left + width > bounds.width - 2 ||
        box.top + LABEL_HEIGHT > bounds.height - 2
      if (outside && !required) {
        continue
      }
      const cost =
        (outside ? 1000 : 0) +
        clear.filter((point) => touches(box, point)).length * 100 +
        taken.filter((other) => overlaps(box, other)).length * 30 +
        dots.filter((point) => touches(box, point)).length * 3 +
        gap / 100
      if (cost < bestCost) {
        best = box
        bestCost = cost
      }
    }
  }
  return best
}
