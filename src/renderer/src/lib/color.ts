/** Small color helpers used by the design system (swatches, contrast checks). */

export type Rgb = readonly [r: number, g: number, b: number]

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

export function parseHex(hex: string): Rgb {
  const match = HEX_RE.exec(hex.trim())
  if (!match?.[1]) throw new Error(`Invalid hex color: ${hex}`)
  let value = match[1]
  if (value.length === 3) value = [...value].map((c) => c + c).join('')
  const n = Number.parseInt(value, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function channel(v: number): number {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/** WCAG 2.x relative luminance. */
export function luminance(color: string | Rgb): number {
  const [r, g, b] = typeof color === 'string' ? parseHex(color) : color
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG 2.x contrast ratio between two colors, from 1 to 21. */
export function contrastRatio(a: string | Rgb, b: string | Rgb): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Picks whichever of the two candidates reads better on top of `background`. */
export function readableOn(background: string, light = '#ffffff', dark = '#10141c'): string {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark
}
