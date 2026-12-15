/**
 * Selecting and transforming ink: the lasso hit test, the selection box with its resize handles,
 * and what moving, resizing, recoloring and pasting do to strokes, shapes and text boxes.
 *
 * Everything is in unrotated page points, like `StrokeObject.points`. Objects are never mutated:
 * each function returns new ones. The stroke functions come first; the `object` ones below work on
 * anything the lasso can select.
 */

import {
  hitsMarkdown,
  mapMarkdownCenter,
  markdownBounds,
  markdownSamples,
  transformMarkdown,
} from './markdown-block'
import { cropBounds, cropSamples, hitsCrop, mapCropCenter, transformCrop } from './crop'
import { HIGHLIGHTER_ALPHA, hitsStroke, inkPoint, type Point } from './ink'
import {
  hitsMark,
  mapMarkPoints,
  markBounds,
  markSamples,
  recolorMark,
  transformMark,
} from './marks'
import type {
  CropObject,
  ImageObject,
  MarkdownObject,
  MarkObject,
  PageRotation,
  ShapePoint,
  StrokeObject,
  StrokePoint,
} from './notebook'
import type { PageSize } from './page-template'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** Share of a stroke's points that must be inside the lasso for the stroke to be selected. */
export const INSIDE_SHARE = 0.5

/** Resizing never makes the selection smaller than this, in points. */
export const MIN_SELECTION_SIZE = 4

/** How far a paste on the page it was copied from lands from the original, in points. */
export const PASTE_OFFSET = 12

/** Room (screen pixels) between the ink and the selection frame, which is also what grabs it. */
export const FRAME_MARGIN = 4

/** `bounds` grown by `margin` on every side. */
export function inflate({ x, y, width, height }: Bounds, margin: number): Bounds {
  return { x: x - margin, y: y - margin, width: width + 2 * margin, height: height + 2 * margin }
}

/** Narrowest line a resize can produce, in points. */
const MIN_STROKE_WIDTH = 0.1

// ---------------------------------------------------------------------------------------------
// Hit testing

/** Even-odd rule: a ray from `p` to the right crosses the polygon's edges an odd number of times. */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [ax, ay] = polygon[i]!
    const [bx, by] = polygon[j]!
    if (ay > p[1] !== by > p[1] && p[0] < ax + ((p[1] - ay) / (by - ay)) * (bx - ax)) {
      inside = !inside
    }
  }
  return inside
}

/** The rectangle with opposite corners `a` and `b`, as a polygon. */
export function rectPolygon(a: Point, b: Point): Point[] {
  return [a, [b[0], a[1]], b, [a[0], b[1]]]
}

/** The strokes the lasso caught: at least `INSIDE_SHARE` of their points are inside it. */
export function strokesInPolygon(
  strokes: readonly StrokeObject[],
  polygon: readonly Point[],
): StrokeObject[] {
  if (polygon.length < 3) return []
  return strokes.filter((stroke) => {
    const inside = stroke.points.filter((p) => pointInPolygon([p[0], p[1]], polygon)).length
    return inside > 0 && inside >= stroke.points.length * INSIDE_SHARE
  })
}

/** The stroke drawn last under `p`, for selecting with a tap; `radius` is the tolerance. */
export function strokeAt(
  strokes: readonly StrokeObject[],
  p: Point,
  radius: number,
): StrokeObject | null {
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    if (hitsStroke(strokes[i]!, p, p, radius)) return strokes[i]!
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// The selection box

/** The box around the ink of the strokes (line width included), or `null` for none. */
export function strokeBounds(strokes: readonly StrokeObject[]): Bounds | null {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const { points, width } of strokes) {
    const half = width / 2
    for (const [x, y] of points) {
      left = Math.min(left, x - half)
      top = Math.min(top, y - half)
      right = Math.max(right, x + half)
      bottom = Math.max(bottom, y + half)
    }
  }
  if (left > right) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type Handle = (typeof HANDLES)[number]

/** Where a handle sits on the box, from -1 (left or top) to 1 (right or bottom) on each axis. */
export function handleDirection(handle: Handle): [x: -1 | 0 | 1, y: -1 | 0 | 1] {
  return [
    handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0,
    handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0,
  ]
}

export function handlePoint(bounds: Bounds, handle: Handle): Point {
  const [x, y] = handleDirection(handle)
  return [bounds.x + (bounds.width * (x + 1)) / 2, bounds.y + (bounds.height * (y + 1)) / 2]
}

/**
 * What a press at `p` grabs: a handle, the box itself (`move`) or nothing. A handle only wins when
 * it is closer than the middle of the box, so a selection as thin as a line can still be moved.
 */
export function selectionHit(bounds: Bounds, p: Point, tolerance: number): Handle | 'move' | null {
  let best: Handle | null = null
  const toMiddle = Math.hypot(
    p[0] - bounds.x - bounds.width / 2,
    p[1] - bounds.y - bounds.height / 2,
  )
  let distance = tolerance
  for (const handle of HANDLES) {
    const [x, y] = handlePoint(bounds, handle)
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d <= distance && d < toMiddle) {
      best = handle
      distance = d
    }
  }
  if (best) return best
  const inside =
    p[0] >= bounds.x &&
    p[0] <= bounds.x + bounds.width &&
    p[1] >= bounds.y &&
    p[1] <= bounds.y + bounds.height
  return inside ? 'move' : null
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

/** `bounds` moved by `dx`, `dy`, kept on the page (a box already past an edge may stay there). */
export function moveBounds(bounds: Bounds, dx: number, dy: number, page: PageSize): Bounds {
  const shift = (start: number, length: number, delta: number, max: number): number =>
    start + clamp(delta, Math.min(-start, 0), Math.max(max - start - length, 0))
  return {
    ...bounds,
    x: shift(bounds.x, bounds.width, dx, page[0]),
    y: shift(bounds.y, bounds.height, dy, page[1]),
  }
}

/**
 * `bounds` after dragging `handle` to `to`. The opposite side stays put; corners keep the
 * proportions, sides stretch one axis. The box never flips and stays on the page.
 */
export function resizeBounds(bounds: Bounds, handle: Handle, to: Point, page: PageSize): Bounds {
  const [dx, dy] = handleDirection(handle)
  /** The fixed edge, the length asked for and the longest one that stays on the page. */
  const axis = (direction: number, start: number, length: number, at: number, max: number) => {
    const fixed = direction < 0 ? start + length : start
    const wanted = direction === 0 ? length : (at - fixed) * direction
    const room = direction === 0 ? length : direction < 0 ? fixed : max - fixed
    return { fixed, wanted, room: Math.max(room, length) }
  }
  const h = axis(dx, bounds.x, bounds.width, to[0], page[0])
  const v = axis(dy, bounds.y, bounds.height, to[1], page[1])
  const smallest = (length: number): number => Math.min(MIN_SELECTION_SIZE, length) / length
  let sx = 1
  let sy = 1
  if (dx !== 0 && dy !== 0) {
    const scale = clamp(
      Math.max(h.wanted / bounds.width, v.wanted / bounds.height),
      Math.max(smallest(bounds.width), smallest(bounds.height)),
      Math.min(h.room / bounds.width, v.room / bounds.height),
    )
    sx = scale
    sy = scale
  } else if (dx !== 0) {
    sx = clamp(h.wanted / bounds.width, smallest(bounds.width), h.room / bounds.width)
  } else {
    sy = clamp(v.wanted / bounds.height, smallest(bounds.height), v.room / bounds.height)
  }
  const width = bounds.width * sx
  const height = bounds.height * sy
  return {
    x: dx < 0 ? h.fixed - width : bounds.x,
    y: dy < 0 ? v.fixed - height : bounds.y,
    width,
    height,
  }
}

// ---------------------------------------------------------------------------------------------
// Changing strokes

/**
 * The strokes mapped from the box `from` to the box `to`, keeping their ids. The line width follows
 * the mean of the two scales.
 */
export function transformStrokes(
  strokes: readonly StrokeObject[],
  from: Bounds,
  to: Bounds,
): StrokeObject[] {
  const sx = from.width > 0 ? to.width / from.width : 1
  const sy = from.height > 0 ? to.height / from.height : 1
  const scale = Math.sqrt(sx * sy)
  return strokes.map((stroke) => ({
    ...stroke,
    width: Math.max(Number((stroke.width * scale).toFixed(2)), MIN_STROKE_WIDTH),
    points: stroke.points.map(([x, y, pressure]) =>
      inkPoint(to.x + (x - from.x) * sx, to.y + (y - from.y) * sy, pressure),
    ),
  }))
}

/** The stroke in `color` (`#rrggbb`); a highlighter keeps its transparency. */
export function recolorStroke(stroke: StrokeObject, color: string): StrokeObject {
  const alpha = stroke.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : ''
  return { ...stroke, color: color.slice(0, 7) + alpha }
}

/** What placing strokes on a page needs to know about it. */
export interface PageFrame {
  /** Unrotated size. */
  size: PageSize
  rotation: PageRotation
}

/**
 * Carries objects from one page to another so they look the same: same orientation on screen and
 * same place relative to the middle of the page, `offset` points further down and right. Ink that
 * would fall outside is moved (and, if it cannot fit, scaled down) onto the page. Text boxes keep
 * their own orientation: only the middle of the box follows the turn.
 */
export function placeObjects<T extends Selectable>(
  objects: readonly T[],
  source: PageFrame,
  target: PageFrame,
  offset = 0,
): T[] {
  const turn = (((source.rotation - target.rotation) % 360) + 360) % 360
  const turnXY = (x: number, y: number): [number, number] => {
    const dx = x - source.size[0] / 2
    const dy = y - source.size[1] / 2
    const [rx, ry] =
      turn === 90 ? [-dy, dx] : turn === 180 ? [-dx, -dy] : turn === 270 ? [dy, -dx] : [dx, dy]
    return [rx + target.size[0] / 2 + offset, ry + target.size[1] / 2 + offset]
  }
  const placed = objects.map((object): T => {
    if (object.type === 'stroke') {
      const stroke = object as StrokeObject
      return {
        ...stroke,
        points: stroke.points.map(([x, y, pressure]: StrokePoint) => {
          const [nx, ny] = turnXY(x, y)
          return inkPoint(nx, ny, pressure)
        }),
      } as T
    }
    if (object.type === 'markdown') {
      return mapMarkdownCenter(object as MarkdownObject, ([x, y]) => turnXY(x, y)) as T
    }
    if (object.type === 'crop' || object.type === 'image') {
      return mapCropCenter(object as CropObject | ImageObject, ([x, y]) => turnXY(x, y)) as T
    }
    return mapMarkPoints(object as MarkObject, ([x, y]): ShapePoint => turnXY(x, y)) as T
  })
  const bounds = objectsBounds(placed)
  if (!bounds) return placed
  const scale = Math.min(1, target.size[0] / bounds.width, target.size[1] / bounds.height)
  const width = bounds.width * scale
  const height = bounds.height * scale
  const fitted: Bounds = {
    x: clamp(bounds.x, 0, target.size[0] - width),
    y: clamp(bounds.y, 0, target.size[1] - height),
    width,
    height,
  }
  const moved = fitted.x !== bounds.x || fitted.y !== bounds.y || scale < 1
  return moved ? transformObjects(placed, bounds, fitted) : placed
}

/** `placeObjects` for strokes alone. */
export function placeStrokes(
  strokes: readonly StrokeObject[],
  source: PageFrame,
  target: PageFrame,
  offset = 0,
): StrokeObject[] {
  return placeObjects(strokes, source, target, offset)
}

// ---------------------------------------------------------------------------------------------
// Any selectable object

/** What the lasso can select. */
export type Selectable = StrokeObject | MarkObject | CropObject | MarkdownObject | ImageObject

/** The box around one object's ink, or `null` for a stroke without points. */
export function objectBounds(object: Selectable): Bounds | null {
  if (object.type === 'stroke') return strokeBounds([object])
  if (object.type === 'markdown') return markdownBounds(object)
  return object.type === 'crop' || object.type === 'image' ? cropBounds(object) : markBounds(object)
}

/** The box around all of `objects`, or `null` for none. */
export function objectsBounds(objects: readonly Selectable[]): Bounds | null {
  let box: Bounds | null = null
  for (const object of objects) {
    const next = objectBounds(object)
    if (!next) continue
    if (!box) {
      box = next
      continue
    }
    const x = Math.min(box.x, next.x)
    const y = Math.min(box.y, next.y)
    box = {
      x,
      y,
      width: Math.max(box.x + box.width, next.x + next.width) - x,
      height: Math.max(box.y + box.height, next.y + next.height) - y,
    }
  }
  return box
}

/** The objects the lasso caught: at least `INSIDE_SHARE` of their points are inside it. */
export function objectsInPolygon<T extends Selectable>(
  objects: readonly T[],
  polygon: readonly Point[],
): T[] {
  if (polygon.length < 3) return []
  return objects.filter((object) => {
    const points: readonly (readonly number[])[] =
      object.type === 'stroke'
        ? (object as StrokeObject).points
        : object.type === 'markdown'
          ? markdownSamples(object as MarkdownObject)
          : object.type === 'crop' || object.type === 'image'
            ? cropSamples(object as CropObject)
            : markSamples(object as MarkObject)
    const inside = points.filter((p) => pointInPolygon([p[0]!, p[1]!], polygon)).length
    return inside > 0 && inside >= points.length * INSIDE_SHARE
  })
}

/** The object drawn last under `p`, for selecting with a tap; `radius` is the tolerance. */
export function objectAt<T extends Selectable>(
  objects: readonly T[],
  p: Point,
  radius: number,
): T | null {
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const object = objects[i]!
    const hit =
      object.type === 'stroke'
        ? hitsStroke(object as StrokeObject, p, p, radius)
        : object.type === 'markdown'
          ? hitsMarkdown(object as MarkdownObject, p, p, radius)
          : object.type === 'crop' || object.type === 'image'
            ? hitsCrop(object as CropObject, p, p, radius)
            : hitsMark(object as MarkObject, p, p, radius)
    if (hit) return object
  }
  return null
}

/** The objects mapped from the box `from` to the box `to`, keeping their ids. */
export function transformObjects<T extends Selectable>(
  objects: readonly T[],
  from: Bounds,
  to: Bounds,
): T[] {
  return objects.map((object) =>
    object.type === 'stroke'
      ? (transformStrokes([object as StrokeObject], from, to)[0] as T)
      : object.type === 'markdown'
        ? transformMarkdown(object as MarkdownObject, from, to)
        : object.type === 'crop' || object.type === 'image'
          ? transformCrop(object as CropObject, from, to)
          : transformMark(object as MarkObject, from, to),
  ) as T[]
}

/** The object in `color` (`#rrggbb`); a highlighter keeps its transparency; a crop has none. */
export function recolorObject<T extends Selectable>(object: T, color: string): T {
  if (object.type === 'crop' || object.type === 'markdown' || object.type === 'image') return object
  return (
    object.type === 'stroke'
      ? recolorStroke(object as StrokeObject, color)
      : recolorMark(object as MarkObject, color)
  ) as T
}
