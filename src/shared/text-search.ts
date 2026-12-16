/**
 * Search in the text of PDF pages. Pure: reading the text is `lib/page-text.ts`.
 *
 * A page's text is flattened into one normalized string (no case, no accents, single spaces, words
 * split by a hyphen at a line end joined back) that remembers where each character came from, so a
 * match can be turned back into boxes on the page.
 */

import { textWidth } from './text'

export type Point = [number, number]

/** A run of text as the PDF places it, in points of the page as shown (before the user rotates). */
export interface TextRun {
  text: string
  /** Start of the baseline. */
  origin: Point
  /** Along the whole baseline, from the origin. */
  along: Point
  /** Up by one line height, from the origin. */
  up: Point
  /** A line ends after this run. */
  eol: boolean
}

/** `x`, `y`, `width`, `height` in points, like a `PageLink`'s. */
export type TextRect = [number, number, number, number]

export interface SearchIndex {
  text: string
  /** For each character of `text`: its run (-1 for a line break) and its span in that run. */
  runs: number[]
  from: number[]
  to: number[]
}

export interface TextMatch {
  start: number
  end: number
}

/** How far below the baseline and above it a highlight reaches, in line heights. */
const DESCENT = -0.22
const ASCENT = 0.9

const fold = (char: string): string =>
  char
    .normalize('NFKD')
    .replace(/[\p{M}­]/gu, '')
    .toLowerCase()

/** A query as it is compared with the text of a page. */
export function normalizeQuery(query: string): string {
  return [...query].map(fold).join('').replace(/\s+/g, ' ').trim()
}

export function buildIndex(runs: readonly TextRun[]): SearchIndex {
  const chars: string[] = []
  const index: SearchIndex = { text: '', runs: [], from: [], to: [] }
  const push = (char: string, run: number, from: number, to: number): void => {
    chars.push(char)
    index.runs.push(run)
    index.from.push(from)
    index.to.push(to)
  }
  const pop = (): void => {
    chars.pop()
    index.runs.pop()
    index.from.pop()
    index.to.pop()
  }
  const isSpace = (): boolean => chars.length === 0 || chars[chars.length - 1] === ' '

  /** The text so far ends in a soft hyphen or in a hyphen after a letter. */
  let hyphen: 'soft' | 'hard' | null = null
  runs.forEach((run, i) => {
    let at = 0
    for (const char of run.text) {
      const next = at + char.length
      // UTF-16 units, so offsets in `text` and in `runs` stay the same.
      for (const unit of fold(char).split('')) {
        if (!/\s/.test(unit)) push(unit, i, at, next)
        else if (!isSpace()) push(' ', i, at, next)
      }
      if (char === '­') hyphen = 'soft'
      else if (char === '-') hyphen = /\p{L}-$/u.test(chars.slice(-2).join('')) ? 'hard' : null
      else hyphen = null
      at = next
    }
    if (!run.eol) return
    if (hyphen === 'hard') pop()
    else if (hyphen === null && !isSpace()) push(' ', -1, 0, 0)
    hyphen = null
  })
  index.text = chars.join('')
  return index
}

/** Every match of an already normalized query, without overlaps. */
export function findMatches(index: SearchIndex, query: string): TextMatch[] {
  const matches: TextMatch[] = []
  if (!query) return matches
  for (let at = index.text.indexOf(query); at >= 0; at = index.text.indexOf(query, at)) {
    matches.push({ start: at, end: at + query.length })
    at += query.length
  }
  return matches
}

/** How far along a run its first `length` characters reach, from 0 to 1. */
function fraction(text: string, length: number): number {
  const whole = textWidth('sans', text, 100)
  return whole > 0 ? textWidth('sans', text.slice(0, length), 100) / whole : 0
}

/** The boxes to highlight for a match, one per run it touches. */
export function matchRects(
  runs: readonly TextRun[],
  index: SearchIndex,
  match: TextMatch,
): TextRect[] {
  const spans = new Map<number, [number, number]>()
  for (let i = match.start; i < match.end; i++) {
    const run = index.runs[i]!
    if (run < 0) continue
    const span = spans.get(run)
    if (span) span[1] = index.to[i]!
    else spans.set(run, [index.from[i]!, index.to[i]!])
  }
  return [...spans].map(([i, [from, to]]) => {
    const { text, origin, along, up } = runs[i]!
    const xs: number[] = []
    const ys: number[] = []
    for (const t of [fraction(text, from), fraction(text, to)]) {
      for (const h of [DESCENT, ASCENT]) {
        xs.push(origin[0] + along[0] * t + up[0] * h)
        ys.push(origin[1] + along[1] * t + up[1] * h)
      }
    }
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y]
  })
}
