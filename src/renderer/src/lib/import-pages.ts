/** Adds pages picked from PDFs to a board: source dedup by hash and positional insertion. */

import type { Board, PdfPage } from '@shared/notebook'
import type { OutlineEntry } from '@shared/outline'

/** Where imported pages go, relative to the current page. */
export type InsertPosition = 'end' | 'before' | 'after'

export interface PdfPageSelection {
  /** SHA-256 of the PDF bytes (as computed by the main process). */
  hash: string
  /** Original file name, for display. */
  name: string
  pageCount: number
  outline?: OutlineEntry[]
  /** 1-based page numbers, in the order they are inserted. */
  pages: number[]
}

/** Index in `pages` where new pages are inserted. */
export function insertionIndex(
  pageCount: number,
  position: InsertPosition,
  currentIndex: number,
): number {
  if (pageCount === 0 || position === 'end') return pageCount
  const current = Math.min(Math.max(currentIndex, 0), pageCount - 1)
  return position === 'before' ? current : current + 1
}

/**
 * Inserts the selected pages into `board` (mutated in place) and returns the index of the first
 * inserted page, or `null` if nothing was selected. A PDF already in the notebook (same hash) is
 * reused instead of being added a second time.
 */
export function addPdfPages(
  board: Board,
  selections: PdfPageSelection[],
  position: InsertPosition,
  currentIndex: number,
  newId: () => string = () => crypto.randomUUID(),
): number | null {
  const pages: PdfPage[] = []
  for (const selection of selections) {
    if (selection.pages.length === 0) continue
    let source = board.sources.find((s) => s.hash === selection.hash)
    if (!source) {
      source = {
        id: newId(),
        hash: selection.hash,
        name: selection.name,
        pageCount: selection.pageCount,
      }
      board.sources.push(source)
    }
    if (selection.outline) source.outline ??= selection.outline
    for (const sourcePage of selection.pages) {
      pages.push({ id: newId(), type: 'pdf', source: source.id, sourcePage, rotation: 0 })
    }
  }
  if (pages.length === 0) return null
  const index = insertionIndex(board.pages.length, position, currentIndex)
  board.pages.splice(index, 0, ...pages)
  return index
}
