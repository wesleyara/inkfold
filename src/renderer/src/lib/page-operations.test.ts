import { describe, expect, it } from 'vitest'
import { createEmptyBoard, type Board, type NotebookPage } from '@shared/notebook'
import {
  deletePages,
  duplicatePages,
  movePages,
  movePagesBy,
  pageRange,
  rotatePages,
  turn,
} from './page-operations'

const page = (id: string): NotebookPage => ({
  id,
  type: 'blank',
  template: 'plain',
  size: [100, 200],
  rotation: 0,
})
const ids = (pages: readonly NotebookPage[]): string[] => pages.map((p) => p.id)
const abcde = ['a', 'b', 'c', 'd', 'e'].map(page)

function board(): Board {
  const b = createEmptyBoard()
  b.pages = ['a', 'b', 'c'].map(page)
  b.objects = [
    {
      id: 's1',
      type: 'stroke',
      page: 'b',
      tool: 'pen',
      color: '#000000',
      width: 2,
      points: [[1, 2, 0.5]],
    },
    { id: 'x1', type: 'sticker', page: 'c', emoji: '*' },
  ]
  return b
}

describe('movePages', () => {
  it('moves a page before the page at the target index', () => {
    expect(ids(movePages(abcde, ['d'], 1))).toEqual(['a', 'd', 'b', 'c', 'e'])
    expect(ids(movePages(abcde, ['a'], 3))).toEqual(['b', 'c', 'a', 'd', 'e'])
    expect(ids(movePages(abcde, ['b'], 5))).toEqual(['a', 'c', 'd', 'e', 'b'])
  })

  it('moves several pages as a block, keeping their order', () => {
    expect(ids(movePages(abcde, ['e', 'b'], 0))).toEqual(['b', 'e', 'a', 'c', 'd'])
    expect(ids(movePages(abcde, ['a', 'c'], 4))).toEqual(['b', 'd', 'a', 'c', 'e'])
  })

  it('leaves the order alone for a drop onto the pages themselves or unknown ids', () => {
    expect(ids(movePages(abcde, ['b'], 1))).toEqual(ids(abcde))
    expect(ids(movePages(abcde, ['b'], 2))).toEqual(ids(abcde))
    expect(ids(movePages(abcde, ['zz'], 0))).toEqual(ids(abcde))
  })

  it('clamps the target and never mutates the input', () => {
    const before = ids(abcde)
    expect(ids(movePages(abcde, ['c'], 99))).toEqual(['a', 'b', 'd', 'e', 'c'])
    expect(ids(movePages(abcde, ['c'], -5))).toEqual(['c', 'a', 'b', 'd', 'e'])
    expect(ids(abcde)).toEqual(before)
  })
})

describe('movePagesBy', () => {
  it('moves a block one step up or down', () => {
    expect(ids(movePagesBy(abcde, ['c'], -1))).toEqual(['a', 'c', 'b', 'd', 'e'])
    expect(ids(movePagesBy(abcde, ['b', 'c'], 1))).toEqual(['a', 'd', 'b', 'c', 'e'])
  })

  it('stops at the ends', () => {
    expect(ids(movePagesBy(abcde, ['a'], -1))).toEqual(ids(abcde))
    expect(ids(movePagesBy(abcde, ['e'], 1))).toEqual(ids(abcde))
  })
})

describe('rotatePages', () => {
  it('turns pages by quarter turns, wrapping around', () => {
    expect(turn(0, 90)).toBe(90)
    expect(turn(270, 90)).toBe(0)
    expect(turn(0, -90)).toBe(270)
  })

  it('replaces turned pages with copies and leaves the rest untouched', () => {
    const b = board()
    const [a, original] = b.pages
    rotatePages(b, ['b'], 90)
    expect(b.pages[0]).toBe(a)
    expect(b.pages[1]).not.toBe(original)
    expect(b.pages[1]!.rotation).toBe(90)
    expect(original!.rotation).toBe(0)
    rotatePages(b, ['b'], -90)
    expect(b.pages[1]!.rotation).toBe(0)
  })

  it('keeps the strokes as they are: they are drawn through the page rotation', () => {
    const b = board()
    const strokes = b.objects
    rotatePages(b, ['b'], 90)
    expect(b.objects).toBe(strokes)
  })
})

describe('duplicatePages', () => {
  it('puts each copy right after its original, with copies of its objects', () => {
    const b = board()
    let n = 0
    const copies = duplicatePages(b, ['b', 'c'], () => `n${++n}`)
    expect(ids(b.pages)).toEqual(['a', 'b', 'n1', 'c', 'n3'])
    expect(copies).toEqual(['n1', 'n3'])
    expect(b.objects.map((o) => [o.id, o.page])).toEqual([
      ['s1', 'b'],
      ['x1', 'c'],
      ['n2', 'n1'],
      ['n4', 'n3'],
    ])
    // the copies are independent: editing one does not change the original
    expect(b.pages[2]).toMatchObject({ type: 'blank', size: [100, 200] })
    ;(b.pages[2] as { size: number[] }).size[0] = 1
    expect((b.pages[1] as { size: number[] }).size[0]).toBe(100)
  })
})

describe('deletePages', () => {
  it('removes pages and their objects, and returns where they started', () => {
    const b = board()
    expect(deletePages(b, ['c', 'b'])).toBe(1)
    expect(ids(b.pages)).toEqual(['a'])
    expect(b.objects).toEqual([])
  })

  it('does nothing for unknown ids', () => {
    const b = board()
    expect(deletePages(b, ['zz'])).toBe(-1)
    expect(b.pages).toHaveLength(3)
  })
})

describe('pageRange', () => {
  it('returns the ids between two indices in either order', () => {
    expect(pageRange(abcde, 1, 3)).toEqual(['b', 'c', 'd'])
    expect(pageRange(abcde, 3, 1)).toEqual(['b', 'c', 'd'])
    expect(pageRange(abcde, 2, 2)).toEqual(['c'])
  })
})
