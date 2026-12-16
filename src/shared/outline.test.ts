import { describe, expect, it } from 'vitest'
import {
  outlinedSources,
  outlineRows,
  parseOutline,
  remapOutline,
  type OutlineEntry,
} from './outline'

const tree: OutlineEntry[] = [
  { title: 'One', page: 1, children: [{ title: 'One.a', page: 2 }] },
  { title: 'Two', page: 3, collapsed: true, children: [{ title: 'Two.a', page: 4 }] },
  { title: 'Link', page: null },
]

describe('parseOutline', () => {
  it('keeps a valid tree as it is', () => {
    expect(parseOutline(tree, 4)).toEqual(tree)
  })

  it('skips broken entries and drops pages out of range', () => {
    expect(parseOutline([null, { page: 1 }, { title: 'A', page: 9, children: 3 }], 4)).toEqual([
      { title: 'A', page: null },
    ])
    expect(parseOutline('nope', 4)).toEqual([])
  })
})

describe('remapOutline', () => {
  it('renumbers kept pages and clears dropped ones, at every level', () => {
    const numbers = new Map([
      [2, 1],
      [3, 2],
    ])
    expect(remapOutline(tree, numbers)).toMatchObject([
      { page: null, children: [{ page: 1 }] },
      { page: 2, children: [{ page: null }] },
      { page: null },
    ])
  })
})

describe('outlineRows', () => {
  const rows = (targets: [number, number][]) =>
    outlineRows(
      tree,
      (page) => new Map(targets).get(page),
      (_key, entry) => !entry.collapsed,
    )

  it('lists open branches only, with their targets', () => {
    expect(rows([[1, 5]]).map((r) => [r.key, r.depth, r.title, r.target])).toEqual([
      ['0', 0, 'One', 5],
      ['0.0', 1, 'One.a', null],
      ['1', 0, 'Two', null],
      ['2', 0, 'Link', null],
    ])
  })
})

describe('outlinedSources', () => {
  it('keeps the sources that have pages in the notebook and an outline, in order', () => {
    const sources = [
      { id: 'a', outline: tree },
      { id: 'b', outline: [] },
      { id: 'c' },
      { id: 'unused', outline: tree },
      { id: 'd', outline: tree },
    ]
    const used = new Set(['a', 'b', 'c', 'd'])
    expect(outlinedSources(sources, used).map((s) => s.id)).toEqual(['a', 'd'])
  })
})
