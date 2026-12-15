/**
 * Canvas helpers shared by every place that draws a page: the viewer, the thumbnail strip and the
 * recent-notebook image. Strokes and blank-page templates are stored in the page's own coordinates
 * (before the user's rotation), so they are drawn through `pageTransform`.
 */

import { toRaw } from 'vue'
import { highlighterBlend, outlinePath, strokeOutline, type Point } from '@shared/ink'
import { shapePath } from '@shared/marks'
import { imageMatrix } from '@shared/image'
import type { ImageObject, MarkObject, PageRotation, StrokeObject } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { BASELINE, FONT_STACKS, textLayout } from '@shared/text'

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
 * The inverse of `pageTransform`: where a point of the page box (`x`, `y` in the same units as
 * `boxWidth` and `boxHeight`) falls on the unrotated page, in points. Kept inside the page.
 */
export function toPagePoint(
  x: number,
  y: number,
  size: PageSize,
  rotation: PageRotation | number,
  boxWidth: number,
  boxHeight: number,
): [number, number] {
  const [shownWidth] = rotatedSize(size, rotation)
  const scale = boxWidth / shownWidth
  const angle = (-rotation * Math.PI) / 180
  const dx = x - boxWidth / 2
  const dy = y - boxHeight / 2
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max)
  return [
    clamp((dx * Math.cos(angle) - dy * Math.sin(angle)) / scale + size[0] / 2, size[0]),
    clamp((dx * Math.sin(angle) + dy * Math.cos(angle)) / scale + size[1] / 2, size[1]),
  ]
}

/** Where a point of the unrotated page falls in its box: the inverse of `toPagePoint`. */
export function fromPagePoint(
  [x, y]: readonly [number, number],
  size: PageSize,
  rotation: PageRotation | number,
  boxWidth: number,
  boxHeight: number,
): [number, number] {
  const [shownWidth] = rotatedSize(size, rotation)
  const scale = boxWidth / shownWidth
  const angle = (rotation * Math.PI) / 180
  const dx = (x - size[0] / 2) * scale
  const dy = (y - size[1] / 2) * scale
  return [
    dx * Math.cos(angle) - dy * Math.sin(angle) + boxWidth / 2,
    dx * Math.sin(angle) + dy * Math.cos(angle) + boxHeight / 2,
  ]
}

/** Outlines already computed. Strokes are immutable, so an entry never goes stale. */
const outlines = new WeakMap<StrokeObject, Point[]>()

function outlineOf(stroke: StrokeObject): Point[] {
  const raw = toRaw(stroke)
  let outline = outlines.get(raw)
  if (!outline) {
    outline = strokeOutline(raw)
    outlines.set(raw, outline)
  }
  return outline
}

type FillContext = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'quadraticCurveTo' | 'closePath' | 'fill' | 'fillStyle'
>

/** Fills an outline given in page points, smoothing through the middle of each edge. */
export function fillOutline(
  ctx: FillContext,
  outline: readonly Point[],
  color: string,
  scale: number,
): void {
  const path = outlinePath(outline)
  if (!path) return
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(path.start[0] * scale, path.start[1] * scale)
  for (const { control, end } of path.curves) {
    ctx.quadraticCurveTo(control[0] * scale, control[1] * scale, end[0] * scale, end[1] * scale)
  }
  ctx.closePath()
  ctx.fill()
}

/** Draws strokes in the order given. The caller sets up the transform and the blend mode. */
export function drawStrokes(
  ctx: FillContext,
  strokes: readonly StrokeObject[],
  scale: number,
): void {
  for (const stroke of strokes) fillOutline(ctx, outlineOf(stroke), stroke.color, scale)
}

/**
 * Draws a page's ink onto a canvas that already holds the page: highlighters first, blended with
 * the paper so the text stays readable, then the pen on top.
 */
export function drawInk(
  ctx: FillContext & Pick<CanvasRenderingContext2D, 'globalCompositeOperation'>,
  strokes: readonly StrokeObject[],
  scale: number,
  paper?: string,
): void {
  ctx.globalCompositeOperation = highlighterBlend(paper)
  drawStrokes(
    ctx,
    strokes.filter((s) => s.tool === 'highlighter'),
    scale,
  )
  ctx.globalCompositeOperation = 'source-over'
  drawStrokes(
    ctx,
    strokes.filter((s) => s.tool === 'pen'),
    scale,
  )
}

/** The context calls shapes and text need. */
type MarkContext = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'bezierCurveTo'
  | 'closePath'
  | 'stroke'
  | 'fillText'
  | 'save'
  | 'restore'
  | 'scale'
  | 'strokeStyle'
  | 'fillStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textBaseline'
>

/** Draws shapes and text boxes in the order given. The caller sets up the transform. */
export function drawMarks(ctx: MarkContext, marks: readonly MarkObject[], scale: number): void {
  for (const mark of marks) {
    if (mark.type === 'shape') {
      ctx.strokeStyle = mark.color
      ctx.lineWidth = mark.width * scale
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (const command of shapePath(mark)) {
        if (command[0] === 'M') ctx.moveTo(command[1] * scale, command[2] * scale)
        else if (command[0] === 'L') ctx.lineTo(command[1] * scale, command[2] * scale)
        else if (command[0] === 'C') {
          ctx.bezierCurveTo(
            command[1] * scale,
            command[2] * scale,
            command[3] * scale,
            command[4] * scale,
            command[5] * scale,
            command[6] * scale,
          )
        } else ctx.closePath()
      }
      ctx.stroke()
      continue
    }
    if (mark.text.trim() === '') continue
    const { lines, lineHeight } = textLayout(mark)
    ctx.fillStyle = mark.color
    ctx.font = `${mark.size * scale}px ${FONT_STACKS[mark.font]}`
    ctx.textBaseline = 'alphabetic'
    lines.forEach((line, index) => {
      if (line === '') return
      ctx.fillText(
        line,
        mark.x * scale,
        (mark.y + index * lineHeight + BASELINE * mark.size) * scale,
      )
    })
  }
}

/**
 * Draws a picture into the box of its image object. `ctx` is set up with `pageTransform`, so the
 * box is in page points; `scale` is the pixels per point it returned.
 */
export function drawImageObject(
  ctx: CanvasRenderingContext2D,
  image: ImageObject,
  picture: CanvasImageSource,
  natural: readonly [number, number],
  scale: number,
): void {
  const [a, b, c, d, e, f] = imageMatrix(image, natural)
  ctx.save()
  ctx.transform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, natural[0], natural[1])
  ctx.restore()
}
