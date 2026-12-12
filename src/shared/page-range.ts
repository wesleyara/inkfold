/**
 * Page range text, as typed in the import dialog: comma-separated page numbers and ranges such as
 * `3, 7-9`. Pages are 1-based.
 */

/**
 * - `syntax`: a part is not a number or a `from-to` range.
 * - `out-of-range`: a page is below 1 or past the last page.
 * - `reversed`: a range ends before it starts (`9-7`).
 */
export type PageRangeErrorCode = 'syntax' | 'out-of-range' | 'reversed'

export interface PageRangeError {
  code: PageRangeErrorCode
  /** The part of the text that is wrong, trimmed. */
  part: string
}

export type PageRangeResult = { ok: true; pages: number[] } | { ok: false; error: PageRangeError }

const PAGE_RE = /^\d+$/
// Hyphen, en dash or em dash, with optional spaces around it.
const RANGE_RE = /^(\d+)\s*[-–—]\s*(\d+)$/

/**
 * Parses `text` for a document of `pageCount` pages. Returns the pages in ascending order without
 * duplicates. Empty text (or empty parts, as in `3,`) selects nothing and is not an error.
 */
export function parsePageRange(text: string, pageCount: number): PageRangeResult {
  const pages = new Set<number>()
  for (const raw of text.split(',')) {
    const part = raw.trim()
    if (part === '') continue
    let from: number
    let to: number
    const range = RANGE_RE.exec(part)
    if (PAGE_RE.test(part)) {
      from = to = Number(part)
    } else if (range) {
      from = Number(range[1])
      to = Number(range[2])
    } else {
      return { ok: false, error: { code: 'syntax', part } }
    }
    if (from < 1 || to < 1 || from > pageCount || to > pageCount) {
      return { ok: false, error: { code: 'out-of-range', part } }
    }
    if (to < from) return { ok: false, error: { code: 'reversed', part } }
    for (let page = from; page <= to; page += 1) pages.add(page)
  }
  return { ok: true, pages: [...pages].sort((a, b) => a - b) }
}

/** Writes pages back as range text, joining runs: `[1, 3, 4, 5]` becomes `1, 3-5`. */
export function formatPageRange(pages: Iterable<number>): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  const parts: string[] = []
  let start = sorted[0]
  let end = start
  for (const page of sorted.slice(1)) {
    if (end !== undefined && page === end + 1) {
      end = page
      continue
    }
    parts.push(start === end ? `${start}` : `${start}-${end}`)
    start = end = page
  }
  if (start !== undefined) parts.push(start === end ? `${start}` : `${start}-${end}`)
  return parts.join(', ')
}
