/**
 * Cropped regions of PDF pages (`CropObject`): geometry, hit tests and the matrices the export
 * needs. Pure, like `marks.ts`; everything is in points of the unrotated page.
 */

import type { Point } from './ink'
import type { CropObject } from './notebook'

export interface CropBox {
  x: number
  y: number
  width: number
  height: number
}

/** Smallest region the crop tool accepts, in points (a stray click is not a crop). */
export const MIN_CROP_SIZE = 8

/** `[a, b, c, d, e, f]` as in PDF: `x' = a x + c y + e`, `y' = b x + d y + f`. */
export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number]

/** Where a crop (or any other box placed on a page, like a picture) sits on its page. */
export const cropBounds = ({ x, y, width, height }: CropBox): CropBox => ({
  x,
  y,
  width,
  height,
})

/** Points that stand for a crop when the lasso decides whether it caught it (a 3 x 3 grid). */
export function cropSamples(crop: CropBox): Point[] {
  const xs = [crop.x, crop.x + crop.width / 2, crop.x + crop.width]
  const ys = [crop.y, crop.y + crop.height / 2, crop.y + crop.height]
  return ys.flatMap((y) => xs.map((x): Point => [x, y]))
}

/** Whether something of `radius` moving from `from` to `to` touches the crop's box. */
export function hitsCrop(crop: CropBox, from: Point, to: Point, radius: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2))
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const x = from[0] + (to[0] - from[0]) * t
    const y = from[1] + (to[1] - from[1]) * t
    if (
      x >= crop.x - radius &&
      x <= crop.x + crop.width + radius &&
      y >= crop.y - radius &&
      y <= crop.y + crop.height + radius
    ) {
      return true
    }
  }
  return false
}

const round = (value: number): number => Math.round(value * 100) / 100

/** The crop mapped from the box `from` to the box `to`, keeping its id and its region. */
export function transformCrop<T extends CropBox>(crop: T, from: CropBox, to: CropBox): T {
  const sx = from.width > 0 ? to.width / from.width : 1
  const sy = from.height > 0 ? to.height / from.height : 1
  return {
    ...crop,
    x: round(to.x + (crop.x - from.x) * sx),
    y: round(to.y + (crop.y - from.y) * sy),
    width: Math.max(round(crop.width * sx), 1),
    height: Math.max(round(crop.height * sy), 1),
  }
}

/**
 * The crop with its middle carried by `map`: like a text box it stays upright on the page, so only
 * the middle follows a turn.
 */
export function mapCropCenter<T extends CropBox>(crop: T, map: (p: Point) => Point): T {
  const [cx, cy] = map([crop.x + crop.width / 2, crop.y + crop.height / 2])
  return { ...crop, x: round(cx - crop.width / 2), y: round(cy - crop.height / 2) }
}

/**
 * The region `a`-`b` (two opposite corners) kept inside the page and at least `MIN_CROP_SIZE`
 * wide and tall, as `[x, y, width, height]`; `null` when it is too small.
 */
export function regionFromCorners(
  a: Point,
  b: Point,
  page: readonly [number, number],
): CropObject['rect'] | null {
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max)
  const x0 = clamp(Math.min(a[0], b[0]), page[0])
  const y0 = clamp(Math.min(a[1], b[1]), page[1])
  const x1 = clamp(Math.max(a[0], b[0]), page[0])
  const y1 = clamp(Math.max(a[1], b[1]), page[1])
  if (x1 - x0 < MIN_CROP_SIZE || y1 - y0 < MIN_CROP_SIZE) return null
  return [round(x0), round(y0), round(x1 - x0), round(y1 - y0)]
}

/** The crop of `rect` from a source page, placed where it was cut from (size unchanged). */
export function cropOf(
  source: string,
  sourcePage: number,
  rect: CropObject['rect'],
  page: string,
  id: string,
): CropObject {
  return {
    id,
    type: 'crop',
    page,
    source,
    sourcePage,
    rect: [...rect],
    x: rect[0],
    y: rect[1],
    width: rect[2],
    height: rect[3],
  }
}

// ---------------------------------------------------------------------------------------------
// Export geometry

/** `first` then `second`: the matrix that applies `first` to a point and `second` to the result. */
export function compose(first: Affine, second: Affine): Affine {
  const [a1, b1, c1, d1, e1, f1] = first
  const [a2, b2, c2, d2, e2, f2] = second
  return [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
    e1 * a2 + f1 * c2 + e2,
    e1 * b2 + f1 * d2 + f2,
  ]
}

export function invert([a, b, c, d, e, f]: Affine): Affine {
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

export function applyAffine([a, b, c, d, e, f]: Affine, [x, y]: Point): Point {
  return [a * x + c * y + e, b * x + d * y + f]
}

/**
 * Matrix that draws the source page's content (the embedded form, in the source's PDF user space)
 * onto the target page's user space. `sourceInk` and `targetInk` are the `inkMatrix` of each page;
 * the region is mapped onto the crop's box, stretching if it was resized.
 */
export function cropMatrix(crop: CropObject, sourceInk: Affine, targetInk: Affine): Affine {
  const [rx, ry, rw, rh] = crop.rect
  const sx = crop.width / rw
  const sy = crop.height / rh
  const placement: Affine = [sx, 0, 0, sy, crop.x - rx * sx, crop.y - ry * sy]
  return compose(compose(invert(sourceInk), placement), targetInk)
}

/** The region as a box of the source's PDF user space: what the form is clipped to. */
export function cropEmbedBox(
  crop: CropObject,
  sourceInk: Affine,
): { left: number; bottom: number; right: number; top: number } {
  const [x, y, w, h] = crop.rect
  const corners = [
    applyAffine(sourceInk, [x, y]),
    applyAffine(sourceInk, [x + w, y]),
    applyAffine(sourceInk, [x + w, y + h]),
    applyAffine(sourceInk, [x, y + h]),
  ]
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  }
}
