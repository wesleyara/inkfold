/** Reads the text of a PDF page with pdf.js (in its worker) and places it on the page. */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Point, TextRun } from '@shared/text-search'

/** The text runs of a page (1-based), in the order the PDF draws them. */
export async function readPageText(doc: PDFDocumentProxy, pageNumber: number): Promise<TextRun[]> {
  const page = await doc.getPage(pageNumber)
  // The page as it is shown: crop box and `/Rotate` applied, like its size.
  const viewport = page.getViewport({ scale: 1 })
  const place = (x: number, y: number): Point => viewport.convertToViewportPoint(x, y) as Point
  const { items } = await page.getTextContent()
  const runs: TextRun[] = []
  for (const item of items) {
    if (!('str' in item)) continue
    const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number]
    const along = Math.hypot(a, b) || 1
    const up = Math.hypot(c, d) || 1
    const height = item.height || up
    const origin = place(e, f)
    const end = place(e + (a / along) * item.width, f + (b / along) * item.width)
    const top = place(e + (c / up) * height, f + (d / up) * height)
    runs.push({
      text: item.str,
      origin,
      along: [end[0] - origin[0], end[1] - origin[1]],
      up: [top[0] - origin[0], top[1] - origin[1]],
      eol: item.hasEOL,
    })
  }
  return runs
}
