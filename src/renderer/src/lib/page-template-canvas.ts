/** Draws a blank page template on a canvas, from the same geometry the PDF export uses. */

import {
  buildPattern,
  DEFAULT_BACKGROUND,
  DEFAULT_SPACING,
  normalizeBackground,
  patternColor,
  type PageSize,
} from '@shared/page-template'

/** The canvas calls used here; lets tests pass a recorder. */
export type TemplateContext = Pick<
  CanvasRenderingContext2D,
  'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'arc' | 'fill'
> & { fillStyle: unknown; strokeStyle: unknown; lineWidth: number }

/** Narrowest mark drawn, in canvas pixels. */
const MIN_PIXELS = 1

/**
 * Paints the paper and the pattern. `size` is the page size in points; `scale` is canvas pixels
 * per point. Draw it before anything else: it covers the whole page.
 */
export function drawPageTemplate(
  ctx: TemplateContext,
  size: PageSize,
  scale: number,
  template: string,
  background: string = DEFAULT_BACKGROUND,
  spacing: number = DEFAULT_SPACING,
): void {
  const paper = normalizeBackground(background)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, size[0] * scale, size[1] * scale)

  const { lines, dots } = buildPattern(template, size, spacing)
  for (const line of lines) {
    ctx.strokeStyle = patternColor(paper, line.strength)
    // Thin lines stay visible in small drawings (previews, thumbnails).
    ctx.lineWidth = Math.max(line.width * scale, MIN_PIXELS)
    ctx.beginPath()
    ctx.moveTo(line.x1 * scale, line.y1 * scale)
    ctx.lineTo(line.x2 * scale, line.y2 * scale)
    ctx.stroke()
  }
  for (const dot of dots) {
    ctx.fillStyle = patternColor(paper, dot.strength)
    ctx.beginPath()
    ctx.arc(dot.x * scale, dot.y * scale, Math.max(dot.radius * scale, MIN_PIXELS), 0, Math.PI * 2)
    ctx.fill()
  }
}
