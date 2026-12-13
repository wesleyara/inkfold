/**
 * Page operations on a board: reorder, duplicate, delete and rotate. Pure functions over plain
 * data, so the store can wrap them in undo history and tests can check them directly.
 *
 * Pages are treated as immutable: an operation that changes a page replaces it with a copy, so a
 * shallow copy of `board.pages` is a complete snapshot for undo.
 */

import type { Board, NotebookObject, NotebookPage, PageRotation } from '@shared/notebook'

/** Deep copy of plain JSON data; unlike `structuredClone` it also accepts Vue reactive proxies. */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/**
 * Moves the pages with `ids` (kept in their current relative order) so they sit before the page
 * now at `toIndex` (`pages.length` for the end). Returns the new page list.
 */
export function movePages(
  pages: readonly NotebookPage[],
  ids: readonly string[],
  toIndex: number,
): NotebookPage[] {
  const moving = new Set(ids)
  const target = Math.min(Math.max(toIndex, 0), pages.length)
  const moved = pages.filter((p) => moving.has(p.id))
  if (moved.length === 0) return pages.slice()
  // Where the insertion point lands once the moved pages are taken out.
  const before = pages.slice(0, target).filter((p) => moving.has(p.id)).length
  const rest = pages.filter((p) => !moving.has(p.id))
  rest.splice(target - before, 0, ...moved)
  return rest
}

/**
 * Moves the pages with `ids` one step up (`-1`) or down (`1`) as a block. Returns the new list,
 * unchanged when the block is already at that end.
 */
export function movePagesBy(
  pages: readonly NotebookPage[],
  ids: readonly string[],
  delta: 1 | -1,
): NotebookPage[] {
  const moving = new Set(ids)
  const indices = pages.flatMap((p, i) => (moving.has(p.id) ? [i] : []))
  if (indices.length === 0) return pages.slice()
  const first = indices[0]!
  const last = indices[indices.length - 1]!
  if (delta < 0) return first === 0 ? pages.slice() : movePages(pages, ids, first - 1)
  return last === pages.length - 1 ? pages.slice() : movePages(pages, ids, last + 2)
}

/** `rotation` turned by `delta` degrees (a multiple of 90), kept in 0..270. */
export function turn(rotation: PageRotation, delta: number): PageRotation {
  return ((((rotation + delta) % 360) + 360) % 360) as PageRotation
}

/**
 * Turns the pages with `ids` by `delta` degrees (90 clockwise, -90 counter-clockwise), in place
 * on `board`. Strokes are stored in the page's own coordinates, so they turn with it.
 */
export function rotatePages(board: Board, ids: readonly string[], delta: 90 | -90): void {
  const turning = new Set(ids)
  board.pages = board.pages.map((page) =>
    turning.has(page.id) ? { ...page, rotation: turn(page.rotation, delta) } : page,
  )
}

/**
 * Copies the pages with `ids`, each placed right after its original, along with their objects.
 * Mutates `board`; returns the ids of the copies in page order.
 */
export function duplicatePages(
  board: Board,
  ids: readonly string[],
  newId: () => string = () => crypto.randomUUID(),
): string[] {
  const copying = new Set(ids)
  const copies: string[] = []
  const objects: NotebookObject[] = []
  const pages: NotebookPage[] = []
  for (const page of board.pages) {
    pages.push(page)
    if (!copying.has(page.id)) continue
    const copy: NotebookPage = { ...clone(page), id: newId() }
    pages.push(copy)
    copies.push(copy.id)
    for (const object of board.objects) {
      if (object.page === page.id) {
        objects.push({ ...clone(object), id: newId(), page: copy.id })
      }
    }
  }
  board.pages = pages
  board.objects = [...board.objects, ...objects]
  return copies
}

/**
 * Removes the pages with `ids` and the objects drawn on them. Mutates `board`; returns the index
 * of the first removed page (or -1 if none matched). Sources stay, so undo can bring pages back.
 */
export function deletePages(board: Board, ids: readonly string[]): number {
  const removing = new Set(ids)
  const first = board.pages.findIndex((p) => removing.has(p.id))
  if (first < 0) return -1
  board.pages = board.pages.filter((p) => !removing.has(p.id))
  board.objects = board.objects.filter((o) => !removing.has(o.page))
  return first
}

/** Ids of the pages from index `from` to index `to` (either order), inclusive. */
export function pageRange(pages: readonly NotebookPage[], from: number, to: number): string[] {
  const [a, b] = from <= to ? [from, to] : [to, from]
  return pages.slice(Math.max(a, 0), b + 1).map((p) => p.id)
}
