/**
 * Draws a blank page template into a pdf-lib page, for the PDF export. It uses the same geometry
 * as the on-screen canvas (`buildPattern`), so both look alike.
 */

import { rgb } from 'pdf-lib'
import {
  buildPattern,
  DEFAULT_BACKGROUND,
  DEFAULT_SPACING,
  normalizeBackground,
  parseHex,
  patternColor,
  type PageSize,
} from './page-template'

type Color = ReturnType<typeof rgb>

/** The part of pdf-lib's `PDFPage` this needs; lets tests pass a recorder. */
export interface PdfPageLike {
  drawRectangle(options: {
    x: number
    y: number
    width: number
    height: number
    color: Color
  }): void
  drawLine(options: {
    start: { x: number; y: number }
    end: { x: number; y: number }
    thickness: number
    color: Color
  }): void
  drawCircle(options: { x: number; y: number; size: number; color: Color }): void
}

function toRgb(hex: string): Color {
  const [r, g, b] = parseHex(hex) ?? [255, 255, 255]
  return rgb(r / 255, g / 255, b / 255)
}

/**
 * Paints the paper and the pattern of a blank page. `size` is the unrotated page size in points;
 * PDF's y axis points up, so every y is flipped.
 */
export function drawTemplateOnPdfPage(
  page: PdfPageLike,
  size: PageSize,
  template: string,
  background: string = DEFAULT_BACKGROUND,
  spacing: number = DEFAULT_SPACING,
): void {
  const [width, height] = size
  const paper = normalizeBackground(background)
  page.drawRectangle({ x: 0, y: 0, width, height, color: toRgb(paper) })

  const { lines, dots } = buildPattern(template, size, spacing)
  for (const line of lines) {
    page.drawLine({
      start: { x: line.x1, y: height - line.y1 },
      end: { x: line.x2, y: height - line.y2 },
      thickness: line.width,
      color: toRgb(patternColor(paper, line.strength)),
    })
  }
  for (const dot of dots) {
    page.drawCircle({
      x: dot.x,
      y: height - dot.y,
      size: dot.radius,
      color: toRgb(patternColor(paper, dot.strength)),
    })
  }
}
