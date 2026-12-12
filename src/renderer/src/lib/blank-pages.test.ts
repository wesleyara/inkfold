import { describe, expect, it } from 'vitest'
import { createEmptyBoard, type Board } from '@shared/notebook'
import { PAGE_PRESETS } from '@shared/page-template'
import {
  addBlankPage,
  DEFAULT_BLANK_OPTIONS,
  displayedSize,
  neighborIndex,
  parseBlankOptions,
  resolveBlankSize,
} from './blank-pages'

function boardWith(ids: string[]): Board {
  const board = createEmptyBoard()
  board.pages = ids.map((id) => ({
    id,
    type: 'blank',
    template: 'plain',
    size: [100, 100],
    rotation: 0,
  }))
  return board
}

const ids = (board: Board): string[] => board.pages.map((p) => p.id)
let n = 0
const newId = (): string => `new${++n}`

describe('resolveBlankSize', () => {
  it('copies the neighbor, or falls back to A4 without one', () => {
    expect(resolveBlankSize('inherit', [300, 400])).toEqual([300, 400])
    expect(resolveBlankSize('inherit', null)).toEqual([...PAGE_PRESETS.a4])
  })

  it('uses the preset sizes, whatever the neighbor', () => {
    expect(resolveBlankSize('a4', [10, 10])).toEqual([...PAGE_PRESETS.a4])
    expect(resolveBlankSize('letter', null)).toEqual([...PAGE_PRESETS.letter])
  })
})

describe('displayedSize', () => {
  it('swaps the size of a page turned sideways', () => {
    const page = { ...boardWith(['a']).pages[0]!, size: [100, 200], rotation: 90 } as never
    expect(displayedSize(page)).toEqual([200, 100])
  })

  it('needs the PDF size for a PDF page', () => {
    const page = { id: 'p', type: 'pdf', source: 's', sourcePage: 1, rotation: 270 } as const
    expect(displayedSize(page)).toBeNull()
    expect(displayedSize(page, [600, 800])).toEqual([800, 600])
  })
})

describe('neighborIndex', () => {
  it('is the last page at the end, the current one otherwise, and none for an empty notebook', () => {
    expect(neighborIndex(0, 'end', 0)).toBeNull()
    expect(neighborIndex(3, 'end', 0)).toBe(2)
    expect(neighborIndex(3, 'after', 1)).toBe(1)
    expect(neighborIndex(3, 'before', 9)).toBe(2)
  })
})

describe('addBlankPage', () => {
  it('inserts a page with the template, paper and spacing, inheriting the neighbor size', () => {
    const board = boardWith(['a', 'b'])
    const index = addBlankPage(
      board,
      { template: 'grid', size: 'inherit', background: '#EEF4FF', spacing: 25 },
      'after',
      0,
      [300, 500],
      newId,
    )
    expect(index).toBe(1)
    expect(ids(board)).toEqual(['a', 'new' + n, 'b'])
    expect(board.pages[1]).toEqual({
      id: `new${n}`,
      type: 'blank',
      template: 'grid',
      size: [300, 500],
      rotation: 0,
      background: '#eef4ff',
      spacing: 25,
    })
  })

  it.each([
    ['before', 1, ['a', 'X', 'b', 'c']],
    ['after', 1, ['a', 'b', 'X', 'c']],
    ['end', 0, ['a', 'b', 'c', 'X']],
  ] as const)('goes %s the current page', (position, current, expected) => {
    const board = boardWith(['a', 'b', 'c'])
    addBlankPage(board, DEFAULT_BLANK_OPTIONS, position, current, null, () => 'X')
    expect(ids(board)).toEqual(expected)
  })

  it('uses a preset size and keeps the spacing in range', () => {
    const board = boardWith([])
    addBlankPage(board, { ...DEFAULT_BLANK_OPTIONS, size: 'letter', spacing: 999 }, 'end', 0, null)
    expect(board.pages[0]).toMatchObject({ size: [612, 792], spacing: 40 })
  })
})

describe('parseBlankOptions', () => {
  it('falls back to the defaults for missing or bad data', () => {
    expect(parseBlankOptions(undefined)).toEqual(DEFAULT_BLANK_OPTIONS)
    expect(
      parseBlankOptions({ template: 'nope', size: 'a3', background: 'red', spacing: 'x' }),
    ).toEqual(DEFAULT_BLANK_OPTIONS)
  })

  it('reads valid saved options', () => {
    expect(
      parseBlankOptions({ template: 'dotted', size: 'a4', background: '#fff8e1', spacing: 15 }),
    ).toEqual({ template: 'dotted', size: 'a4', background: '#fff8e1', spacing: 15 })
  })
})
