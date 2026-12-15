/**
 * Metrics of the three standard PDF fonts text boxes use, taken from pdf-lib. They decide where
 * lines wrap on screen and in the export, which is what keeps the two the same.
 */

import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib'
import type { TextFont } from './notebook'
import { setTextMeasure } from './text'

export const STANDARD_FONT_NAMES: Record<TextFont, StandardFonts> = {
  sans: StandardFonts.Helvetica,
  serif: StandardFonts.TimesRoman,
  mono: StandardFonts.Courier,
}

interface Metrics {
  font: PDFFont
  chars: Set<number>
}

let loaded: Promise<Record<TextFont, Metrics>> | null = null

/** What the standard fonts can encode (WinAnsi); anything else is written as `?`. */
function encodable(text: string, chars: ReadonlySet<number>): string {
  let out = ''
  for (const char of text) out += chars.has(char.codePointAt(0)!) ? char : '?'
  return out
}

/** Text as the PDF fonts will write it: letters they have are kept, others become `?`. */
export function pdfText(text: string, chars: ReadonlySet<number>): string {
  return encodable(text, chars)
}

/** Loads the metrics once and makes `layoutText` use them. Safe to call again. */
export function loadTextMetrics(): Promise<void> {
  loaded ??= (async () => {
    const doc = await PDFDocument.create()
    const entries = await Promise.all(
      (Object.keys(STANDARD_FONT_NAMES) as TextFont[]).map(async (name) => {
        const font = await doc.embedFont(STANDARD_FONT_NAMES[name])
        return [name, { font, chars: new Set(font.getCharacterSet()) }] as const
      }),
    )
    return Object.fromEntries(entries) as Record<TextFont, Metrics>
  })()
  return loaded.then((metrics) => {
    setTextMeasure((font, text, size) => {
      const { font: pdfFont, chars } = metrics[font]
      return pdfFont.widthOfTextAtSize(encodable(text, chars), size)
    })
  })
}
