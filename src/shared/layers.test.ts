// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { reorderObjects } from './layers'
import type { NotebookObject } from './notebook'

const block = (id: string, page = 'p'): NotebookObject =>
  ({
    id,
    type: 'markdown',
    page,
    kind: 'block',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    markdown: 'a',
    fontSize: 12,
  }) as NotebookObject
const stroke = (id: string, page = 'p'): NotebookObject =>
  ({
    id,
    type: 'stroke',
    page,
    tool: 'pen',
    color: '#000000',
    width: 1,
    points: [],
  }) as NotebookObject

const ids = (list: NotebookObject[]): string[] => list.map((o) => o.id)

describe('reorderObjects', () => {
  const list = [block('a'), stroke('s1'), block('b'), block('c'), stroke('s2')]

  it('moves one step among objects of the same layer, skipping the others', () => {
    expect(ids(reorderObjects(list, new Set(['a']), 'forward'))).toEqual([
      'b',
      's1',
      'a',
      'c',
      's2',
    ])
    expect(ids(reorderObjects(list, new Set(['c']), 'backward'))).toEqual([
      'a',
      's1',
      'c',
      'b',
      's2',
    ])
  })

  it('goes to the very front or back of its layer', () => {
    expect(ids(reorderObjects(list, new Set(['a']), 'front'))).toEqual(
      ['b', 's1', 'c', 'a', 's2'].map((x) => x),
    )
    expect(ids(reorderObjects(list, new Set(['c']), 'back'))).toEqual(['c', 's1', 'a', 'b', 's2'])
  })

  it('moves a group together and keeps its inner order', () => {
    expect(ids(reorderObjects(list, new Set(['a', 'b']), 'forward'))).toEqual(
      ['c', 's1', 'a', 'b', 's2'].map((x) => x),
    )
  })

  it('returns the same list when nothing can move, and ignores other pages', () => {
    expect(reorderObjects(list, new Set(['c']), 'forward')).toBe(list)
    const other = [block('a', 'p'), block('x', 'q'), block('b', 'p')]
    expect(ids(reorderObjects(other, new Set(['a']), 'forward'))).toEqual(['b', 'x', 'a'])
  })
})
