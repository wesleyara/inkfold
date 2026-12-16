/**
 * Text boxes: how a text wraps into lines. The screen and the PDF export both draw the lines this
 * returns, at the positions it gives, so a box looks the same in both.
 *
 * Widths come from the metrics of the standard PDF fonts (`text-metrics.ts`). Until those are
 * loaded a rough estimate is used, which only matters for tests that skip loading them.
 */

import type { TextFont, TextObject } from './notebook'

/** Line spacing, as a multiple of the font size. */
export const LINE_HEIGHT = 1.25

/** Where the baseline of the first line sits below the top of the box, as a multiple of the size. */
export const BASELINE = 1.03

/** Smallest and largest text sizes, in points. */
export const TEXT_SIZES = { min: 4, max: 144 }

/** The narrowest a text box can be, in points. */
export const MIN_TEXT_WIDTH = 24

export type TextMeasure = (font: TextFont, text: string, size: number) => number

const estimate: TextMeasure = (font, text, size) =>
  [...text].length * size * (font === 'mono' ? 0.6 : 0.5)

let measure: TextMeasure = estimate

/** Installs the real font metrics (see `loadTextMetrics`). */
export function setTextMeasure(next: TextMeasure | null): void {
  measure = next ?? estimate
}

/** Width of `text` with the metrics in use. */
export const textWidth: TextMeasure = (font, text, size) => measure(font, text, size)

/** CSS font stacks for drawing on a canvas: metric-compatible faces of the PDF fonts. */
export const FONT_STACKS: Record<TextFont, string> = {
  sans: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", serif',
  mono: '"Courier New", Courier, "Liberation Mono", monospace',
}

/**
 * Splits `text` into the lines of a box `width` points wide. Paragraphs break at newlines, words
 * at spaces; a word wider than the box breaks between letters. Blank lines are kept.
 */
export function layoutText(text: string, width: number, font: TextFont, size: number): string[] {
  const fits = (line: string): boolean => measure(font, line, size) <= width
  const lines: string[] = []
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    let line = ''
    for (const word of paragraph.split(/(?<= )/)) {
      if (fits(line + word.trimEnd())) {
        line += word
        continue
      }
      if (line) lines.push(line.trimEnd())
      let rest = word
      while (!fits(rest.trimEnd()) && [...rest].length > 1) {
        const letters = [...rest]
        let count = letters.length - 1
        while (count > 1 && !fits(letters.slice(0, count).join(''))) count -= 1
        lines.push(letters.slice(0, count).join(''))
        rest = letters.slice(count).join('')
      }
      line = rest
    }
    lines.push(line.trimEnd())
  }
  return lines
}

export interface TextLayout {
  lines: string[]
  /** Distance between baselines. */
  lineHeight: number
  /** Height of the whole box. */
  height: number
}

export function textLayout(text: Pick<TextObject, 'text' | 'width' | 'font' | 'size'>): TextLayout {
  const lines = layoutText(text.text, text.width, text.font, text.size)
  const lineHeight = text.size * LINE_HEIGHT
  return { lines, lineHeight, height: lines.length * lineHeight }
}

/** Baseline of line `index`, in page points from the top of the page. */
export const lineBaseline = (text: Pick<TextObject, 'y' | 'size'>, index: number): number =>
  text.y + (index * LINE_HEIGHT + BASELINE) * text.size
