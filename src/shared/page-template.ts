/**
 * Blank page templates (plain, lined, grid, dotted, millimeter) as vector geometry.
 *
 * `buildPattern` turns a template and a page size into lines and dots in page points. The screen
 * (canvas) and the PDF export both draw exactly these primitives, so a template looks the same in
 * the app and in the exported file. No DOM or PDF library is used here.
 */

export const PAGE_TEMPLATES = ['plain', 'lined', 'grid', 'dotted', 'millimeter'] as const
export type PageTemplate = (typeof PAGE_TEMPLATES)[number]

export const isPageTemplate = (value: unknown): value is PageTemplate =>
  (PAGE_TEMPLATES as readonly unknown[]).includes(value)

/** PDF points per millimeter. */
export const POINTS_PER_MM = 72 / 25.4

/** Page size presets in PDF points, portrait. */
export const PAGE_PRESETS = {
  a4: [595.28, 841.89],
  letter: [612, 792],
} as const satisfies Record<string, readonly [number, number]>
export type PagePreset = keyof typeof PAGE_PRESETS

export type PageSize = [width: number, height: number]

export const DEFAULT_BACKGROUND = '#ffffff'
/** Distance between pattern lines or dots, in points. Ignored by `plain` and `millimeter`. */
export const DEFAULT_SPACING = 20
export const MIN_SPACING = 10
export const MAX_SPACING = 40

/** A straight line of the pattern. `strength` (0 to 1) is how far the line color is from the paper. */
export interface PatternLine {
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
  strength: number
}

export interface PatternDot {
  x: number
  y: number
  radius: number
  strength: number
}

export interface PagePattern {
  lines: PatternLine[]
  dots: PatternDot[]
}

/** Whether the spacing setting changes this template. */
export const templateUsesSpacing = (template: string): boolean =>
  template === 'lined' || template === 'grid' || template === 'dotted'

export const clampSpacing = (spacing: number): number =>
  Math.min(MAX_SPACING, Math.max(MIN_SPACING, Number.isFinite(spacing) ? spacing : DEFAULT_SPACING))

/** Distance of the first mark from the edge, so the margins on both sides are equal. */
const centeredOffset = (length: number, step: number): number => (length % step) / 2

/** Marks stay at least this far from the page edge: a line on the edge would be cut in half. */
const EDGE_INSET = 0.5

function positions(length: number, step: number, offset: number): number[] {
  const out: number[] = []
  for (let p = offset; p <= length - EDGE_INSET; p += step) {
    if (p >= EDGE_INSET) out.push(p)
  }
  return out
}

const horizontal = (y: number, width: number, w: number, strength: number): PatternLine => ({
  x1: 0,
  y1: y,
  x2: w,
  y2: y,
  width,
  strength,
})

const vertical = (x: number, width: number, h: number, strength: number): PatternLine => ({
  x1: x,
  y1: 0,
  x2: x,
  y2: h,
  width,
  strength,
})

function millimeterLines(w: number, h: number): PatternLine[] {
  const step = POINTS_PER_MM
  // Center the 1 cm blocks, then count millimeters from there.
  const block = step * 10
  const axis = (length: number, make: (at: number, w: number, s: number) => PatternLine) => {
    const origin = centeredOffset(length, block)
    const lines: PatternLine[] = []
    for (let i = 0; ; i += 1) {
      const at = origin + i * step
      if (at > length - EDGE_INSET) break
      if (at < EDGE_INSET) continue
      if (i % 10 === 0) lines.push(make(at, 0.7, 0.85))
      else if (i % 5 === 0) lines.push(make(at, 0.45, 0.55))
      else lines.push(make(at, 0.25, 0.3))
    }
    return lines
  }
  return [
    ...axis(h, (y, width, s) => horizontal(y, width, w, s)),
    ...axis(w, (x, width, s) => vertical(x, width, h, s)),
  ]
}

/**
 * The vector pattern of `template` on a `width` x `height` page. `spacing` is in points and only
 * affects lined, grid and dotted pages. An unknown template is drawn as a plain page.
 */
export function buildPattern(
  template: string,
  [width, height]: PageSize,
  spacing: number = DEFAULT_SPACING,
): PagePattern {
  const step = clampSpacing(spacing)
  const lines: PatternLine[] = []
  const dots: PatternDot[] = []

  switch (template) {
    case 'lined': {
      // Writing lines start below a top margin of two rows and stop one row above the bottom.
      const first = step * 2
      for (let y = first; y <= height - step; y += step) {
        lines.push(horizontal(y, 0.6, width, 0.55))
      }
      break
    }
    case 'grid': {
      for (const y of positions(height, step, centeredOffset(height, step))) {
        lines.push(horizontal(y, 0.5, width, 0.45))
      }
      for (const x of positions(width, step, centeredOffset(width, step))) {
        lines.push(vertical(x, 0.5, height, 0.45))
      }
      break
    }
    case 'dotted': {
      const radius = 0.9
      const xs = positions(width, step, centeredOffset(width, step))
      for (const y of positions(height, step, centeredOffset(height, step))) {
        for (const x of xs) {
          if (x >= radius && x <= width - radius && y >= radius && y <= height - radius) {
            dots.push({ x, y, radius, strength: 0.7 })
          }
        }
      }
      break
    }
    case 'millimeter':
      lines.push(...millimeterLines(width, height))
      break
    default:
      break
  }
  return { lines, dots }
}

// ---------------------------------------------------------------------------------------------
// Color

/** Parses `#rgb`, `#rrggbb` or `#rrggbbaa` into 0-255 channels (alpha ignored). */
export function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim())
  const hex = m?.[1]
  if (!hex) return null
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex.slice(0, 6)
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ]
}

const toHex = (channels: [number, number, number]): string =>
  `#${channels.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

const luminance = ([r, g, b]: [number, number, number]): number =>
  (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

/** Pattern ink: a muted blue on light paper, a pale blue-gray on dark paper. */
const INK_ON_LIGHT: [number, number, number] = [0x3b, 0x5b, 0x8c]
const INK_ON_DARK: [number, number, number] = [0xc8, 0xd3, 0xe6]

/**
 * Opaque color of a pattern mark on `background`: the ink blended in by `strength`. Opaque on
 * purpose, so the canvas and the PDF show the same color without relying on transparency.
 */
export function patternColor(background: string, strength: number): string {
  const paper = parseHex(background) ?? [255, 255, 255]
  const ink = luminance(paper) > 0.5 ? INK_ON_LIGHT : INK_ON_DARK
  const t = Math.min(1, Math.max(0, strength))
  return toHex([
    paper[0] + (ink[0] - paper[0]) * t,
    paper[1] + (ink[1] - paper[1]) * t,
    paper[2] + (ink[2] - paper[2]) * t,
  ])
}

/** `#rrggbb` to use for a page background, falling back to white for anything else. */
export function normalizeBackground(color: unknown): string {
  if (typeof color !== 'string') return DEFAULT_BACKGROUND
  const rgb = parseHex(color)
  return rgb ? toHex(rgb) : DEFAULT_BACKGROUND
}
