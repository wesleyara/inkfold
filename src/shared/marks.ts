/**
 * Shapes and text boxes ("marks"): the vector geometry both the canvas and the PDF export draw,
 * plus what the lasso and the eraser need to know about them (bounds, hits, transforms).
 *
 * Everything is in unrotated page points, like strokes. Marks are never mutated.
 */

import type { Point } from './ink'
import type {
  MarkObject,
  ShapeKind,
  ShapeObject,
  ShapePoint,
  TextFont,
  TextObject,
} from './notebook'
import { textLayout, TEXT_SIZES, MIN_TEXT_WIDTH } from './text'

export type PathCommand =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Z']

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

const round = (value: number, decimals = 2): number => Number(value.toFixed(decimals))

// ---------------------------------------------------------------------------------------------
// Making shapes

/** Angle steps (degrees) a line snaps to while Shift is held. */
export const SNAP_ANGLE = 15

/**
 * The two points of a shape dragged from `start` to `end`. With `constrain` (Shift) a rectangle
 * becomes a square, an ellipse a circle, and lines and arrows snap to `SNAP_ANGLE` steps; axes
 * get the same length on both.
 */
export function dragPoints(
  kind: ShapeKind,
  start: Point,
  end: Point,
  constrain: boolean,
): [ShapePoint, ShapePoint] {
  let [x, y] = end
  const dx = x - start[0]
  const dy = y - start[1]
  if (constrain) {
    if (kind === 'line' || kind === 'arrow') {
      const step = (SNAP_ANGLE * Math.PI) / 180
      const angle = Math.round(Math.atan2(dy, dx) / step) * step
      const length = Math.hypot(dx, dy)
      x = start[0] + Math.cos(angle) * length
      y = start[1] + Math.sin(angle) * length
    } else {
      const side = Math.max(Math.abs(dx), Math.abs(dy))
      x = start[0] + Math.sign(dx || 1) * side
      y = start[1] + Math.sign(dy || 1) * side
    }
  }
  return [
    [round(start[0]), round(start[1])],
    [round(x), round(y)],
  ]
}

// ---------------------------------------------------------------------------------------------
// Geometry

/** Arrowheads: length is at least this, or this many line widths. */
const HEAD_MIN = 7
const HEAD_WIDTHS = 4
const HEAD_ANGLE = (28 * Math.PI) / 180
/** Distance between the ticks of an axis, in points. */
export const TICK_SPACING = 24
const KAPPA = 0.5522847498307936

/** The arrowhead at `tip` for a line that arrives from `from`: two barbs, drawn as `V`. */
function head(from: Point, tip: Point, width: number): PathCommand[] {
  const dx = tip[0] - from[0]
  const dy = tip[1] - from[1]
  const length = Math.hypot(dx, dy)
  if (length === 0) return []
  const size = Math.min(Math.max(HEAD_MIN, width * HEAD_WIDTHS), length * 0.6)
  const back = Math.atan2(dy, dx) + Math.PI
  const barb = (turn: number): PathCommand => [
    'L',
    tip[0] + Math.cos(back + turn) * size,
    tip[1] + Math.sin(back + turn) * size,
  ]
  const first = barb(HEAD_ANGLE) as readonly ['L', number, number]
  return [['M', first[1], first[2]], ['L', tip[0], tip[1]], barb(-HEAD_ANGLE)]
}

/** A smooth open or closed curve through `points` (Catmull-Rom, as cubic Béziers). */
function smooth(points: readonly ShapePoint[], closed: boolean): PathCommand[] {
  const n = points.length
  const at = (i: number): ShapePoint =>
    closed ? points[((i % n) + n) % n]! : points[Math.min(Math.max(i, 0), n - 1)]!
  const path: PathCommand[] = [['M', points[0]![0], points[0]![1]]]
  const segments = closed ? n : n - 1
  for (let i = 0; i < segments; i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    path.push([
      'C',
      p1[0] + (p2[0] - p0[0]) / 6,
      p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6,
      p2[1] - (p3[1] - p1[1]) / 6,
      p2[0],
      p2[1],
    ])
  }
  if (closed) path.push(['Z'])
  return path
}

function axisTicks(origin: Point, end: Point, horizontal: boolean, width: number): PathCommand[] {
  const length = Math.abs(horizontal ? end[0] - origin[0] : end[1] - origin[1])
  const direction = Math.sign(horizontal ? end[0] - origin[0] : end[1] - origin[1])
  const reach = Math.max(2, width * 1.5)
  const margin = Math.max(HEAD_MIN, width * HEAD_WIDTHS)
  const path: PathCommand[] = []
  for (let d = TICK_SPACING; d < length - margin; d += TICK_SPACING) {
    const [x, y] = horizontal
      ? [origin[0] + d * direction, origin[1]]
      : [origin[0], origin[1] + d * direction]
    path.push(
      horizontal ? ['M', x, y - reach] : ['M', x - reach, y],
      horizontal ? ['L', x, y + reach] : ['L', x + reach, y],
    )
  }
  return path
}

/** The path of a shape, to be stroked with a round pen of `shape.width`. */
export function shapePath(
  shape: Pick<ShapeObject, 'shape' | 'points' | 'width' | 'closed'>,
): PathCommand[] {
  const { points, width } = shape
  const a = points[0]!
  const b = points[points.length - 1]!
  switch (shape.shape) {
    case 'line':
      return [
        ['M', a[0], a[1]],
        ['L', b[0], b[1]],
      ]
    case 'arrow':
      return [['M', a[0], a[1]], ['L', b[0], b[1]], ...head(a, b, width)]
    case 'rect':
      return [['M', a[0], a[1]], ['L', b[0], a[1]], ['L', b[0], b[1]], ['L', a[0], b[1]], ['Z']]
    case 'ellipse': {
      const cx = (a[0] + b[0]) / 2
      const cy = (a[1] + b[1]) / 2
      const rx = Math.abs(b[0] - a[0]) / 2
      const ry = Math.abs(b[1] - a[1]) / 2
      return [
        ['M', cx + rx, cy],
        ['C', cx + rx, cy + KAPPA * ry, cx + KAPPA * rx, cy + ry, cx, cy + ry],
        ['C', cx - KAPPA * rx, cy + ry, cx - rx, cy + KAPPA * ry, cx - rx, cy],
        ['C', cx - rx, cy - KAPPA * ry, cx - KAPPA * rx, cy - ry, cx, cy - ry],
        ['C', cx + KAPPA * rx, cy - ry, cx + rx, cy - KAPPA * ry, cx + rx, cy],
        ['Z'],
      ]
    }
    case 'axes': {
      const xEnd: Point = [b[0], a[1]]
      const yEnd: Point = [a[0], b[1]]
      return [
        ['M', a[0], a[1]],
        ['L', xEnd[0], xEnd[1]],
        ...head(a, xEnd, width),
        ['M', a[0], a[1]],
        ['L', yEnd[0], yEnd[1]],
        ...head(a, yEnd, width),
        ...axisTicks(a, b, true, width),
        ...axisTicks(a, b, false, width),
      ]
    }
    case 'polygon': {
      const path: PathCommand[] = points.map((p, i) => [i === 0 ? 'M' : 'L', p[0], p[1]] as const)
      if (shape.closed) path.push(['Z'])
      return path
    }
    case 'curve':
      return points.length < 3
        ? shapePath({ ...shape, shape: 'polygon' })
        : smooth(points, !!shape.closed)
  }
}

/** The path as polylines (curves cut into short segments), for hit tests and bounds. */
export function flattenPath(path: readonly PathCommand[]): Point[][] {
  const lines: Point[][] = []
  let line: Point[] = []
  let start: Point = [0, 0]
  const end = (): void => {
    if (line.length > 0) lines.push(line)
    line = []
  }
  for (const command of path) {
    if (command[0] === 'M') {
      end()
      start = [command[1], command[2]]
      line = [start]
    } else if (command[0] === 'L') {
      line.push([command[1], command[2]])
    } else if (command[0] === 'C') {
      const [, x1, y1, x2, y2, x3, y3] = command
      const [x0, y0] = line[line.length - 1] ?? start
      const steps = 16
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps
        const u = 1 - t
        line.push([
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ])
      }
    } else if (line.length > 0) {
      line.push(start)
    }
  }
  end()
  return lines
}

// ---------------------------------------------------------------------------------------------
// Bounds

/** The box around a shape's ink (line width included). */
export function shapeBounds(shape: ShapeObject): Box {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const line of flattenPath(shapePath(shape))) {
    for (const [x, y] of line) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  const half = shape.width / 2
  return {
    x: left - half,
    y: top - half,
    width: right - left + shape.width,
    height: bottom - top + shape.width,
  }
}

/** The box of a text: its full width and as many lines as it wraps into. */
export function textBounds(text: TextObject): Box {
  return { x: text.x, y: text.y, width: text.width, height: textLayout(text).height }
}

export const markBounds = (mark: MarkObject): Box =>
  mark.type === 'shape' ? shapeBounds(mark) : textBounds(mark)

// ---------------------------------------------------------------------------------------------
// Hits (lasso and eraser)

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t =
    length === 0 ? 0 : Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length, 0), 1)
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Whether `p` is inside the box grown by `margin`. */
export const inBox = (box: Box, p: Point, margin = 0): boolean =>
  p[0] >= box.x - margin &&
  p[0] <= box.x + box.width + margin &&
  p[1] >= box.y - margin &&
  p[1] <= box.y + box.height + margin

/** Whether something of `radius` moving from `from` to `to` touches the mark. */
export function hitsMark(mark: MarkObject, from: Point, to: Point, radius: number): boolean {
  if (mark.type === 'text') {
    const box = textBounds(mark)
    const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2))
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps
      if (inBox(box, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], radius)) {
        return true
      }
    }
    return false
  }
  const reach = radius + mark.width / 2
  for (const line of flattenPath(shapePath(mark))) {
    if (line.length === 1 && pointSegmentDistance(line[0]!, from, to) <= reach) return true
    for (let i = 1; i < line.length; i += 1) {
      const a = line[i - 1]!
      const b = line[i]!
      // Each end of one segment against the other (a crossing has a zero distance at the cross).
      const crossing =
        Math.sign((b[0] - a[0]) * (from[1] - a[1]) - (b[1] - a[1]) * (from[0] - a[0])) *
          Math.sign((b[0] - a[0]) * (to[1] - a[1]) - (b[1] - a[1]) * (to[0] - a[0])) <
          0 &&
        Math.sign((to[0] - from[0]) * (a[1] - from[1]) - (to[1] - from[1]) * (a[0] - from[0])) *
          Math.sign((to[0] - from[0]) * (b[1] - from[1]) - (to[1] - from[1]) * (b[0] - from[0])) <
          0
      if (
        crossing ||
        Math.min(
          pointSegmentDistance(a, from, to),
          pointSegmentDistance(b, from, to),
          pointSegmentDistance(from, a, b),
          pointSegmentDistance(to, a, b),
        ) <= reach
      ) {
        return true
      }
    }
  }
  return false
}

/** Points that stand for a mark when the lasso decides whether it caught it. */
export function markSamples(mark: MarkObject): Point[] {
  if (mark.type === 'shape') {
    return flattenPath(shapePath(mark)).flatMap((line) => line)
  }
  const { x, y, width, height } = textBounds(mark)
  const xs = [x, x + width / 2, x + width]
  const ys = [y, y + height / 2, y + height]
  return ys.flatMap((py) => xs.map((px): Point => [px, py]))
}

// ---------------------------------------------------------------------------------------------
// Changing marks

const MIN_SHAPE_WIDTH = 0.1

/** The mark mapped from the box `from` to the box `to`, keeping its id. */
export function transformMark<T extends MarkObject>(mark: T, from: Box, to: Box): T {
  const sx = from.width > 0 ? to.width / from.width : 1
  const sy = from.height > 0 ? to.height / from.height : 1
  const scale = Math.sqrt(sx * sy)
  const map = (x: number, y: number): ShapePoint => [
    round(to.x + (x - from.x) * sx),
    round(to.y + (y - from.y) * sy),
  ]
  if (mark.type === 'text') {
    const text = mark as TextObject
    const [x, y] = map(text.x, text.y)
    return {
      ...text,
      x,
      y,
      width: Math.max(round(text.width * sx), MIN_TEXT_WIDTH),
      size: Math.min(Math.max(round(text.size * scale), TEXT_SIZES.min), TEXT_SIZES.max),
    } as T
  }
  const shape = mark as ShapeObject
  return {
    ...shape,
    width: Math.max(round(shape.width * scale), MIN_SHAPE_WIDTH),
    points: shape.points.map(([x, y]) => map(x, y)),
  } as T
}

export const recolorMark = <T extends MarkObject>(mark: T, color: string): T => ({
  ...mark,
  color: color.slice(0, 7),
})

/** The mark with its anchors or position moved by `dx`, `dy`. */
export function moveMark<T extends MarkObject>(mark: T, dx: number, dy: number): T {
  if (mark.type === 'text') {
    const text = mark as TextObject
    return { ...text, x: round(text.x + dx), y: round(text.y + dy) } as T
  }
  const shape = mark as ShapeObject
  return {
    ...shape,
    points: shape.points.map(([x, y]) => [round(x + dx), round(y + dy)] as ShapePoint),
  } as T
}

/** The same mark with `x`, `y` of every point passed through `map`. */
export function mapMarkPoints<T extends MarkObject>(
  mark: T,
  map: (p: ShapePoint) => ShapePoint,
): T {
  if (mark.type === 'text') {
    // A text box stays upright in the page: only the middle of its box follows the turn.
    const text = mark as TextObject
    const box = textBounds(text)
    const [cx, cy] = map([box.x + box.width / 2, box.y + box.height / 2])
    return { ...text, x: round(cx - box.width / 2), y: round(cy - box.height / 2) } as T
  }
  const shape = mark as ShapeObject
  return { ...shape, points: shape.points.map((p) => map(p)) } as T
}

export type { ShapeObject, TextObject, TextFont }
