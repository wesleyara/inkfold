/** Adds blank (template) pages to a board: size inheritance, insertion point and saved defaults. */

import {
  clampSpacing,
  DEFAULT_BACKGROUND,
  DEFAULT_SPACING,
  isPageTemplate,
  normalizeBackground,
  PAGE_PRESETS,
  type PageSize,
  type PageTemplate,
} from '@shared/page-template'
import type { BlankPage, Board, NotebookPage } from '@shared/notebook'
import { insertionIndex, type InsertPosition } from './import-pages'

/** `inherit` copies the neighbor page's size; the others are fixed presets. */
export type BlankSize = 'inherit' | 'a4' | 'letter'

export interface BlankPageOptions {
  template: PageTemplate
  size: BlankSize
  /** Paper color, `#rrggbb`. */
  background: string
  /** Pattern spacing in points. */
  spacing: number
}

export const DEFAULT_BLANK_OPTIONS: BlankPageOptions = {
  template: 'plain',
  size: 'inherit',
  background: DEFAULT_BACKGROUND,
  spacing: DEFAULT_SPACING,
}

/** Key of `board.preferences` where the options last used in the dialog are kept. */
export const BLANK_PREFERENCE_KEY = 'blankPage'

/** Reads saved options leniently: anything missing or invalid falls back to the default. */
export function parseBlankOptions(raw: unknown): BlankPageOptions {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const size = o['size']
  return {
    template: isPageTemplate(o['template']) ? o['template'] : DEFAULT_BLANK_OPTIONS.template,
    size: size === 'inherit' || size === 'a4' || size === 'letter' ? size : 'inherit',
    background: normalizeBackground(o['background']),
    spacing: clampSpacing(typeof o['spacing'] === 'number' ? o['spacing'] : DEFAULT_SPACING),
  }
}

/** The size a page is shown at: its size turned by its rotation. */
export function displayedSize(page: NotebookPage, pdfSize?: PageSize): PageSize | null {
  const base = page.type === 'blank' ? page.size : (pdfSize ?? null)
  if (!base) return null
  return page.rotation % 180 === 0 ? [base[0], base[1]] : [base[1], base[0]]
}

/** Index of the page whose size a new page copies: the last one at the end, else the current one. */
export function neighborIndex(
  pageCount: number,
  position: InsertPosition,
  currentIndex: number,
): number | null {
  if (pageCount === 0) return null
  if (position === 'end') return pageCount - 1
  return Math.min(Math.max(currentIndex, 0), pageCount - 1)
}

/** Size in points for the chosen preset; `inherit` with no neighbor falls back to A4. */
export function resolveBlankSize(size: BlankSize, neighbor: PageSize | null): PageSize {
  if (size === 'inherit') return neighbor ? [neighbor[0], neighbor[1]] : [...PAGE_PRESETS.a4]
  return [...PAGE_PRESETS[size]]
}

/**
 * Inserts one blank page into `board` (mutated in place) and returns its index. `neighborSize` is
 * the displayed size of the page at `neighborIndex(...)`, if known.
 */
export function addBlankPage(
  board: Board,
  options: BlankPageOptions,
  position: InsertPosition,
  currentIndex: number,
  neighborSize: PageSize | null,
  newId: () => string = () => crypto.randomUUID(),
): number {
  const page: BlankPage = {
    id: newId(),
    type: 'blank',
    template: options.template,
    size: resolveBlankSize(options.size, neighborSize),
    rotation: 0,
    background: normalizeBackground(options.background),
    spacing: clampSpacing(options.spacing),
  }
  const index = insertionIndex(board.pages.length, position, currentIndex)
  board.pages.splice(index, 0, page)
  return index
}
