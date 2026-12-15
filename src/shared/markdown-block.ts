/**
 * Markdown blocks (`MarkdownObject`): geometry and hit tests. Pure, like `crop.ts`; everything is
 * in points of the unrotated page. A block stays upright on the page, so a page turn only moves
 * its middle.
 */

import type { Point } from './ink'
import type { MarkdownObject } from './notebook'

export interface MarkdownBox {
  x: number
  y: number
  width: number
  height: number
}

/** Smallest block the tool accepts, in points (a stray click is not a block). */
export const MIN_MARKDOWN_SIZE = 24

/** Font size a new block starts with, in points. */
export const DEFAULT_MARKDOWN_FONT_SIZE = 12
export const DEFAULT_FORMULA_FONT_SIZE = 18

const round = (value: number): number => Math.round(value * 100) / 100

export const markdownBounds = ({ x, y, width, height }: MarkdownObject): MarkdownBox => ({
  x,
  y,
  width,
  height,
})

/** Points that stand for a block when the lasso decides whether it caught it (a 3 x 3 grid). */
export function markdownSamples(block: MarkdownObject): Point[] {
  const xs = [block.x, block.x + block.width / 2, block.x + block.width]
  const ys = [block.y, block.y + block.height / 2, block.y + block.height]
  return ys.flatMap((y) => xs.map((x): Point => [x, y]))
}

/** Whether something of `radius` moving from `from` to `to` touches the block's box. */
export function hitsMarkdown(
  block: MarkdownObject,
  from: Point,
  to: Point,
  radius: number,
): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2))
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const x = from[0] + (to[0] - from[0]) * t
    const y = from[1] + (to[1] - from[1]) * t
    if (
      x >= block.x - radius &&
      x <= block.x + block.width + radius &&
      y >= block.y - radius &&
      y <= block.y + block.height + radius
    ) {
      return true
    }
  }
  return false
}

/**
 * The block mapped from the box `from` to the box `to`. A `formula` scales as a whole (its font
 * size follows, so the text grows with the box); a `block` or `page` changes its box only.
 */
export function transformMarkdown(
  block: MarkdownObject,
  from: MarkdownBox,
  to: MarkdownBox,
): MarkdownObject {
  const sx = from.width > 0 ? to.width / from.width : 1
  const sy = from.height > 0 ? to.height / from.height : 1
  const moved = {
    ...block,
    x: round(to.x + (block.x - from.x) * sx),
    y: round(to.y + (block.y - from.y) * sy),
  }
  if (block.kind === 'formula') {
    const scale = Math.sqrt(sx * sy)
    return {
      ...moved,
      width: Math.max(round(block.width * scale), 1),
      height: Math.max(round(block.height * scale), 1),
      fontSize: Math.max(round(block.fontSize * scale), 1),
    }
  }
  return {
    ...moved,
    width: Math.max(round(block.width * sx), MIN_MARKDOWN_SIZE / 2),
    height: Math.max(round(block.height * sy), MIN_MARKDOWN_SIZE / 2),
  }
}

/** The block with its middle carried by `map` (it stays upright across a page turn). */
export function mapMarkdownCenter(block: MarkdownObject, map: (p: Point) => Point): MarkdownObject {
  const [cx, cy] = map([block.x + block.width / 2, block.y + block.height / 2])
  return { ...block, x: round(cx - block.width / 2), y: round(cy - block.height / 2) }
}

/** The box `a`-`b` (two opposite corners) kept inside the page; `null` when it is too small. */
export function boxFromCorners(
  a: Point,
  b: Point,
  page: readonly [number, number],
): MarkdownBox | null {
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max)
  const x0 = clamp(Math.min(a[0], b[0]), page[0])
  const y0 = clamp(Math.min(a[1], b[1]), page[1])
  const x1 = clamp(Math.max(a[0], b[0]), page[0])
  const y1 = clamp(Math.max(a[1], b[1]), page[1])
  if (x1 - x0 < MIN_MARKDOWN_SIZE || y1 - y0 < MIN_MARKDOWN_SIZE) return null
  return { x: round(x0), y: round(y0), width: round(x1 - x0), height: round(y1 - y0) }
}

/** A new block of `kind` in `box`, with the font size that kind starts with. */
export function newMarkdown(
  id: string,
  page: string,
  kind: MarkdownObject['kind'],
  box: MarkdownBox,
  markdown = '',
): MarkdownObject {
  return {
    id,
    type: 'markdown',
    page,
    kind,
    ...box,
    markdown,
    fontSize: kind === 'formula' ? DEFAULT_FORMULA_FONT_SIZE : DEFAULT_MARKDOWN_FONT_SIZE,
  }
}

/** The box of a Markdown page's block: the page minus a margin. */
export function pageBlockBox(size: readonly [number, number], margin = 36): MarkdownBox {
  return {
    x: margin,
    y: margin,
    width: Math.max(size[0] - margin * 2, MIN_MARKDOWN_SIZE),
    height: Math.max(size[1] - margin * 2, MIN_MARKDOWN_SIZE),
  }
}
