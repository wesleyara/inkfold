import { describe, expect, it } from 'vitest'
import { createEmptyBoard, type Board, type NotebookPage } from '@shared/notebook'
import { addPdfPages, insertionIndex, type PdfPageSelection } from './import-pages'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function counter(): () => string {
  let n = 0
  return () => `id-${(n += 1)}`
}

function blank(id: string): NotebookPage {
  return { id, type: 'blank', template: 'plain', size: [100, 100], rotation: 0 }
}

const selA: PdfPageSelection = { hash: HASH_A, name: 'a.pdf', pageCount: 3, pages: [1, 3] }
const selB: PdfPageSelection = { hash: HASH_B, name: 'b.pdf', pageCount: 2, pages: [2] }

describe('insertionIndex', () => {
  it.each([
    [0, 'before', 0, 0],
    [0, 'after', 0, 0],
    [3, 'end', 0, 3],
    [3, 'before', 1, 1],
    [3, 'after', 1, 2],
    [3, 'after', 2, 3],
    [3, 'after', 99, 3],
    [3, 'before', -1, 0],
  ] as const)('pages=%i %s current=%i -> %i', (count, position, current, index) => {
    expect(insertionIndex(count, position, current)).toBe(index)
  })
})

describe('addPdfPages', () => {
  it('adds the sources and pages in selection order', () => {
    const board = createEmptyBoard()
    expect(addPdfPages(board, [selA, selB], 'end', 0, counter())).toBe(0)
    expect(board.sources).toEqual([
      { id: 'id-1', hash: HASH_A, name: 'a.pdf', pageCount: 3 },
      { id: 'id-4', hash: HASH_B, name: 'b.pdf', pageCount: 2 },
    ])
    expect(board.pages.map((p) => p.type === 'pdf' && [p.source, p.sourcePage])).toEqual([
      ['id-1', 1],
      ['id-1', 3],
      ['id-4', 2],
    ])
  })

  it('records the outline on the source, also one added before it was read', () => {
    const board = createEmptyBoard()
    const outline = [{ title: 'One', page: 1 }]
    addPdfPages(board, [selA], 'end', 0, counter())
    addPdfPages(board, [{ ...selA, outline }], 'end', 0, counter())
    expect(board.sources).toHaveLength(1)
    expect(board.sources[0]!.outline).toEqual(outline)
  })

  it('reuses a source already in the notebook', () => {
    const board = createEmptyBoard()
    addPdfPages(board, [selA], 'end', 0, counter())
    addPdfPages(board, [{ ...selA, name: 'copy.pdf', pages: [2] }], 'end', 0, () => 'new')
    expect(board.sources).toHaveLength(1)
    expect(board.pages.at(-1)).toMatchObject({ source: 'id-1', sourcePage: 2 })
  })

  it.each([
    ['end', ['p1', 'p2', 'p3', 'new']],
    ['before', ['p1', 'new', 'p2', 'p3']],
    ['after', ['p1', 'p2', 'new', 'p3']],
  ] as const)('inserts %s the current page', (position, order) => {
    const board: Board = { ...createEmptyBoard(), pages: [blank('p1'), blank('p2'), blank('p3')] }
    let next = 0
    const ids = (): string => (next++ === 0 ? 'src' : 'new')
    addPdfPages(board, [{ ...selB, pages: [1] }], position, 1, ids)
    expect(board.pages.map((p) => p.id)).toEqual(order)
  })

  it('does nothing when no page is selected', () => {
    const board = createEmptyBoard()
    expect(addPdfPages(board, [{ ...selA, pages: [] }], 'end', 0)).toBeNull()
    expect(board.sources).toEqual([])
  })
})
