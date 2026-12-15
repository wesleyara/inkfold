/**
 * Ink geometry, shared by every place that draws or edits strokes (canvas now, PDF export later):
 * the outline of a stroke, how highlighters blend with the page, and the two erasers.
 *
 * Everything is in unrotated page points, like `StrokeObject.points`.
 */

import { getStroke, type StrokeOptions } from 'perfect-freehand'
import type { NotebookObject, StrokeObject, StrokePoint } from './notebook'

export type InkTool = StrokeObject['tool']

export type Point = readonly [x: number, y: number]

/** `stroke` removes whole strokes; `area` removes only what is under the eraser. */
export type EraserMode = 'stroke' | 'area'

/** Pressure stored for devices that do not report one (mouse) or when pressure is turned off. */
export const DEFAULT_PRESSURE = 0.5

/** Alpha appended to highlighter colors (`#rrggbb` + this). */
export const HIGHLIGHTER_ALPHA = '8c'

/** How much the pressure changes the width of a pen stroke. */
const PEN_THINNING = 0.6

const OUTLINE_OPTIONS: Record<InkTool, StrokeOptions> = {
  pen: { thinning: PEN_THINNING, smoothing: 0.5, streamline: 0.3 },
  highlighter: { thinning: 0, smoothing: 0.5, streamline: 0.3 },
}

/**
 * The filled outline of a stroke as a polygon. The live stroke and the committed one go through
 * this same function, so nothing jumps when the pen is lifted.
 */
export function strokeOutline(stroke: Pick<StrokeObject, 'tool' | 'width' | 'points'>): Point[] {
  return getStroke(stroke.points as number[][], {
    ...OUTLINE_OPTIONS[stroke.tool],
    size: stroke.width,
    simulatePressure: false,
    last: true,
  }) as unknown as Point[]
}

/** A smoothed outline: starts at `start`; each curve is a quadratic through `control` to `end`. */
export interface OutlinePath {
  start: Point
  curves: { control: Point; end: Point }[]
}

const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/**
 * The closed path that fills an outline, smoothing through the middle of each edge; `null` for an
 * outline too small to have an area. Screen and PDF export both fill this path.
 */
export function outlinePath(outline: readonly Point[]): OutlinePath | null {
  if (outline.length < 3) return null
  return {
    start: middle(outline[outline.length - 1]!, outline[0]!),
    curves: outline.map((control, i) => ({
      control,
      end: middle(control, outline[(i + 1) % outline.length]!),
    })),
  }
}

/**
 * How highlighter ink combines with what is under it, so the text stays readable: it darkens
 * light paper and lightens dark paper.
 */
export function highlighterBlend(paper?: string): 'multiply' | 'screen' {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(paper ?? '')
  if (!match) return 'multiply'
  const [r, g, b] = match.slice(1).map((hex) => Number.parseInt(hex, 16))
  return 0.299 * r! + 0.587 * g! + 0.114 * b! < 96 ? 'screen' : 'multiply'
}

const round = (value: number, decimals: number): number => Number(value.toFixed(decimals))

/** A point trimmed to the precision worth saving. */
export function inkPoint(x: number, y: number, pressure: number): StrokePoint {
  return [round(x, 2), round(y, 2), round(Math.min(Math.max(pressure, 0), 1), 3)]
}

// ---------------------------------------------------------------------------------------------
// Erasing

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t =
    length === 0 ? 0 : Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length, 0), 1)
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Whether the open segments `ab` and `cd` cross each other. */
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point): number =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsCross(a, b, c, d)) return 0
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  )
}

const xy = (p: StrokePoint): Point => [p[0], p[1]]

/**
 * How close an eraser of `radius` must come to the center line of the segment `a`-`b` to touch its
 * ink. A pressed pen draws wider than `width` (same formula as perfect-freehand).
 */
function reachOf(stroke: StrokeObject, a: StrokePoint, b: StrokePoint, radius: number): number {
  const thinning = stroke.tool === 'pen' ? PEN_THINNING : 0
  return radius + stroke.width * (0.5 - thinning * (0.5 - Math.max(a[2], b[2])))
}

/** Whether the eraser, moving from `from` to `to`, touches the stroke. */
export function hitsStroke(stroke: StrokeObject, from: Point, to: Point, radius: number): boolean {
  const { points } = stroke
  const first = points[0]
  if (points.length === 1) {
    return pointSegmentDistance(xy(first!), from, to) <= reachOf(stroke, first!, first!, radius)
  }
  return points.slice(1).some((b, i) => {
    const a = points[i]!
    return segmentDistance(xy(a), xy(b), from, to) <= reachOf(stroke, a, b, radius)
  })
}

const between = (a: StrokePoint, b: StrokePoint, t: number): StrokePoint =>
  inkPoint(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

/**
 * The part `[t0, t1]` of the segment `a`-`b` that is within `reach` of the eraser path, or `null`.
 * The distance to a segment is convex along a line, so that part is a single interval: find the
 * closest point, then the two ends around it.
 */
function erasedInterval(
  a: StrokePoint,
  b: StrokePoint,
  from: Point,
  to: Point,
  reach: number,
): [number, number] | null {
  const distance = (t: number): number =>
    pointSegmentDistance([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], from, to)
  let low = 0
  let high = 1
  for (let i = 0; i < 40; i += 1) {
    const third = (high - low) / 3
    if (distance(low + third) < distance(high - third)) high -= third
    else low += third
  }
  const closest = [0, 1, (low + high) / 2].reduce((best, t) =>
    distance(t) < distance(best) ? t : best,
  )
  if (distance(closest) > reach) return null
  /** The edge of the interval between `outside` and `closest`. */
  const edge = (outside: number): number => {
    if (distance(outside) <= reach) return outside
    let out = outside
    let inside = closest
    for (let i = 0; i < 30; i += 1) {
      const middle = (out + inside) / 2
      if (distance(middle) <= reach) inside = middle
      else out = middle
    }
    return out
  }
  return [edge(0), edge(1)]
}

/** Pieces shorter than this are leftovers of a cut, not ink anyone can see. */
const MIN_PIECE_LENGTH = 0.2

function isVisible(points: StrokePoint[]): boolean {
  let length = 0
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])
    if (length >= MIN_PIECE_LENGTH) return true
  }
  return false
}

/**
 * Cuts out of the stroke what the eraser covers. Returns `null` if it was not touched, else the
 * remaining pieces (none if it was erased completely) as new strokes.
 */
export function eraseArea(
  stroke: StrokeObject,
  from: Point,
  to: Point,
  radius: number,
  newId: () => string,
): StrokeObject[] | null {
  const { points } = stroke
  const first = points[0]
  if (!first) return null
  if (points.length === 1) return hitsStroke(stroke, from, to, radius) ? [] : null

  const pieces: StrokePoint[][] = []
  let piece: StrokePoint[] = [first]
  let touched = false
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!
    const b = points[i]!
    const erased = erasedInterval(a, b, from, to, reachOf(stroke, a, b, radius))
    if (!erased) {
      piece.push(b)
      continue
    }
    touched = true
    const [t0, t1] = erased
    if (t0 > 0) piece.push(between(a, b, t0))
    else piece.pop()
    pieces.push(piece)
    piece = t1 < 1 ? [between(a, b, t1), b] : []
  }
  if (!touched) return null
  pieces.push(piece)
  return pieces.filter(isVisible).map((kept) => ({ ...stroke, id: newId(), points: kept }))
}

/**
 * Runs the eraser over `strokes` and returns what is left, in drawing order. Returns the same
 * array when nothing was touched. Pieces of a cut stroke take its place.
 */
export function erase(
  strokes: readonly StrokeObject[],
  from: Point,
  to: Point,
  radius: number,
  mode: EraserMode,
  newId: () => string = () => crypto.randomUUID(),
): readonly StrokeObject[] {
  let changed = false
  const left = strokes.flatMap((stroke) => {
    if (mode === 'stroke') {
      if (!hitsStroke(stroke, from, to, radius)) return [stroke]
      changed = true
      return []
    }
    const pieces = eraseArea(stroke, from, to, radius, newId)
    if (!pieces) return [stroke]
    changed = true
    return pieces
  })
  return changed ? left : strokes
}

/**
 * Puts the result of an erase back among all the notebook's objects: `before` are the page's
 * strokes when the gesture started, `after` what it left. Each new piece goes where the stroke it
 * was cut from was.
 */
export function replaceStrokes(
  objects: readonly NotebookObject[],
  replaced: ReadonlyMap<string, readonly NotebookObject[]>,
): NotebookObject[] {
  return objects.flatMap<NotebookObject>((object) => [...(replaced.get(object.id) ?? [object])])
}
