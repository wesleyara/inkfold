/**
 * Geometry of the page viewer: where each page sits, which pages are visible, which page is the
 * current one, fit-to-width / fit-to-page zoom and keeping a point still while zooming.
 *
 * Everything here is pure and works in CSS pixels, so it can be tested without a DOM. Page sizes
 * are the displayed sizes in PDF points (user rotation already applied).
 */

import type { PageSize } from '@shared/page-template'

/** CSS pixels per PDF point at 100% zoom (a point is 1/72 in, a CSS pixel 1/96 in). */
export const PX_PER_POINT = 96 / 72

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8

/** Zoom levels the zoom in / zoom out buttons step through. */
export const ZOOM_STEPS = [
  0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8,
] as const

/** Levels offered in the zoom menu. */
export const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const

export interface LayoutOptions {
  /** Space between pages, CSS px. */
  gap: number
  /** Space around the pages, CSS px. */
  padding: number
}

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = { gap: 16, padding: 24 }

export interface PageRect {
  /** Index in the list of laid out pages. */
  index: number
  top: number
  left: number
  width: number
  height: number
}

export interface ViewerLayout {
  rects: PageRect[]
  /** Size of the scrollable content, CSS px. */
  width: number
  height: number
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

/**
 * Stacks the pages vertically, centered horizontally in `viewportWidth` (or in the widest page
 * when that is wider). Pages are drawn at `zoom`, or all at `pageWidth` CSS px when it is given
 * (the thumbnail strip).
 */
export function computeLayout(
  sizes: readonly PageSize[],
  zoom: number,
  viewportWidth: number,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
  pageWidth?: number,
): ViewerLayout {
  const scale = zoom * PX_PER_POINT
  const boxes = sizes.map(([w, h]) => {
    const width = pageWidth ?? w * scale
    return [width, pageWidth === undefined ? h * scale : (h * pageWidth) / w] as const
  })
  const widest = boxes.reduce((max, [w]) => Math.max(max, w), 0)
  const width = Math.max(viewportWidth, widest + options.padding * 2)
  const rects: PageRect[] = []
  let top = options.padding
  boxes.forEach(([w, h], index) => {
    rects.push({ index, top, left: (width - w) / 2, width: w, height: h })
    top += h + options.gap
  })
  const height = rects.length === 0 ? 0 : top - options.gap + options.padding
  return { rects, width, height }
}

/** First rect whose bottom edge is below `y` (binary search; rects are sorted by top). */
function firstEndingAfter(rects: readonly PageRect[], y: number): number {
  let lo = 0
  let hi = rects.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const rect = rects[mid]!
    if (rect.top + rect.height <= y) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Pages to mount for the viewport `[scrollTop, scrollTop + height)`, extended by `overscan` CSS
 * px above and below. Returns `[start, end)`; empty when there are no pages.
 */
export function visibleRange(
  layout: ViewerLayout,
  scrollTop: number,
  height: number,
  overscan = 0,
): [number, number] {
  const { rects } = layout
  if (rects.length === 0) return [0, 0]
  const top = scrollTop - overscan
  const bottom = scrollTop + height + overscan
  const start = Math.min(firstEndingAfter(rects, top), rects.length - 1)
  let end = start
  while (end < rects.length && rects[end]!.top < bottom) end += 1
  return [start, Math.max(end, start + 1)]
}

/**
 * The page the user is on: the one taking the most of the viewport height. Ties go to the
 * upper page. Returns -1 when there are no pages.
 */
export function currentPageAt(layout: ViewerLayout, scrollTop: number, height: number): number {
  const [start, end] = visibleRange(layout, scrollTop, height)
  let best = -1
  let bestShown = -1
  for (let i = start; i < end; i += 1) {
    const rect = layout.rects[i]!
    const shown =
      Math.min(rect.top + rect.height, scrollTop + height) - Math.max(rect.top, scrollTop)
    if (shown > bestShown) {
      best = i
      bestShown = shown
    }
  }
  return best
}

/** Zoom at which `size` fills the viewport width (minus padding). */
export function fitWidthZoom(
  size: PageSize,
  viewportWidth: number,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): number {
  return clampZoom((viewportWidth - options.padding * 2) / (size[0] * PX_PER_POINT))
}

/** Zoom at which the whole of `size` fits in the viewport (minus padding). */
export function fitPageZoom(
  size: PageSize,
  viewportWidth: number,
  viewportHeight: number,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): number {
  const byWidth = (viewportWidth - options.padding * 2) / (size[0] * PX_PER_POINT)
  const byHeight = (viewportHeight - options.padding * 2) / (size[1] * PX_PER_POINT)
  return clampZoom(Math.min(byWidth, byHeight))
}

/**
 * Zoom factor for one Ctrl+wheel event, `deltaY` already in pixels.
 *
 * Chromium reports a trackpad pinch as Ctrl+wheel events with small fractional deltas, scaled so
 * that the fingers' scale is `exp(-Σdelta / 100)`: following that keeps the page under the fingers.
 * A mouse wheel sends whole notches (around 100 px), which that rule would turn into 2.7x jumps,
 * so those zoom gently instead (about 18% a notch).
 */
export function wheelZoomFactor(deltaY: number): number {
  const pinch = !Number.isInteger(deltaY)
  return Math.exp(-deltaY / (pinch ? 100 : 500))
}

/** Next level of `ZOOM_STEPS` above (`1`) or below (`-1`) `zoom`. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const epsilon = 1e-3
  if (direction > 0) return ZOOM_STEPS.find((z) => z > zoom + epsilon) ?? MAX_ZOOM
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - epsilon) ?? MIN_ZOOM
}

/**
 * A spot on a page, as fractions of the page box (outside 0..1 for a spot in the margins), so it
 * can be found again after the layout changes (zoom, new pages, sizes loaded).
 */
export interface PageAnchor {
  index: number
  u: number
  v: number
}

/** The anchor under the content point `(x, y)`: the page containing it, or the nearest one. */
export function anchorAt(layout: ViewerLayout, x: number, y: number): PageAnchor | null {
  const { rects } = layout
  if (rects.length === 0) return null
  let i = Math.min(firstEndingAfter(rects, y), rects.length - 1)
  // In the gap above page i, the page above is nearer when y is closer to its bottom.
  const prev = rects[i - 1]
  if (prev && y < rects[i]!.top && y - (prev.top + prev.height) < rects[i]!.top - y) i -= 1
  const rect = rects[i]!
  return {
    index: rect.index,
    u: (x - rect.left) / rect.width,
    v: (y - rect.top) / rect.height,
  }
}

/** Content point of `anchor` in `layout`, or `null` if its page is not laid out. */
export function anchorPoint(
  layout: ViewerLayout,
  anchor: PageAnchor,
): { x: number; y: number } | null {
  const rect = layout.rects.find((r) => r.index === anchor.index)
  if (!rect) return null
  return { x: rect.left + anchor.u * rect.width, y: rect.top + anchor.v * rect.height }
}

/**
 * Scroll offsets that put `anchor` back under the viewport point `(viewX, viewY)`, clamped to
 * the scrollable range.
 */
export function scrollForAnchor(
  layout: ViewerLayout,
  anchor: PageAnchor,
  viewX: number,
  viewY: number,
  viewportWidth: number,
  viewportHeight: number,
): { left: number; top: number } | null {
  const point = anchorPoint(layout, anchor)
  if (!point) return null
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max)
  return {
    left: clamp(point.x - viewX, Math.max(layout.width - viewportWidth, 0)),
    top: clamp(point.y - viewY, Math.max(layout.height - viewportHeight, 0)),
  }
}

/**
 * Pixel width to render a page bitmap at for `cssWidth` CSS px: rounded up to a step so small
 * zoom changes reuse the bitmap, and capped so a bitmap never exceeds `maxPixels`.
 */
export function bitmapWidth(
  cssWidth: number,
  aspect: number,
  pixelRatio: number,
  maxPixels = 8_000_000,
  step = 128,
): number {
  const wanted = Math.max(step, Math.ceil((cssWidth * pixelRatio) / step) * step)
  const capped = Math.floor(Math.sqrt(maxPixels / Math.max(aspect, 1e-3)))
  return Math.max(1, Math.min(wanted, capped))
}
