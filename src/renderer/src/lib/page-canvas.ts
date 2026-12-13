/**
 * Canvas helpers shared by every place that draws a page: the viewer, the thumbnail strip and the
 * recent-notebook image. Strokes and blank-page templates are stored in the page's own coordinates
 * (before the user's rotation), so they are drawn through `pageTransform`.
 */

import type { PageRotation, StrokeObject } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'

/** `size` turned by `rotation`: what the page looks like on screen. */
export function rotatedSize(size: PageSize, rotation: number): PageSize {
  return rotation % 180 === 0 ? [size[0], size[1]] : [size[1], size[0]]
}

/**
 * Sets up `ctx` so that drawing in page points (unrotated, origin top left) lands on a canvas of
 * `canvasWidth` x `canvasHeight` pixels showing the page turned by `rotation`. Returns the scale in
 * pixels per point. Pair with `ctx.save()` / `ctx.restore()`.
 */
export function pageTransform(
  ctx: Pick<CanvasRenderingContext2D, 'translate' | 'rotate'>,
  size: PageSize,
  rotation: PageRotation | number,
  canvasWidth: number,
  canvasHeight: number,
): number {
  const [shownWidth] = rotatedSize(size, rotation)
  const scale = canvasWidth / shownWidth
  ctx.translate(canvasWidth / 2, canvasHeight / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.translate((-size[0] * scale) / 2, (-size[1] * scale) / 2)
  return scale
}

/**
 * Draws committed strokes as plain polylines. A placeholder until the ink card brings the
 * pressure-aware renderer; good enough to see existing annotations while navigating.
 */
export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly StrokeObject[],
  scale: number,
): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.points
    if (!first) continue
    ctx.strokeStyle = stroke.color
    ctx.lineWidth = Math.max(stroke.width * scale, 0.75)
    ctx.beginPath()
    ctx.moveTo(first[0] * scale, first[1] * scale)
    for (const [x, y] of rest) ctx.lineTo(x * scale, y * scale)
    if (rest.length === 0) ctx.lineTo(first[0] * scale + 0.01, first[1] * scale)
    ctx.stroke()
  }
}
