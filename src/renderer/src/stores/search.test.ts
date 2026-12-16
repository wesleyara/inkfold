import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { TextRun } from '@shared/text-search'
import { useNotebookStore } from './notebook'
import { useSearchStore } from './search'
import { useViewerStore } from './viewer'

const runs = (text: string): TextRun[] => [
  { text, origin: [0, 20], along: [100, 0], up: [0, -10], eol: false },
]

const pdf = (id: string, sourcePage: number) =>
  ({ id, type: 'pdf', source: 's1', sourcePage, rotation: 0 }) as const

function setup() {
  const notebook = useNotebookStore()
  notebook.board = {
    schemaVersion: 2,
    sources: [{ id: 's1', hash: 'h', name: 'a.pdf' }],
    pages: [pdf('p1', 1), pdf('p2', 2), pdf('p3', 1)],
    objects: [],
  } as never
  const search = useSearchStore()
  search.show()
  search.add('h:1', runs('cat and cat'))
  search.add('h:2', runs('dog'))
  return { notebook, search }
}

describe('search store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('lists matches in notebook order, on every copy of a page', () => {
    const { search } = setup()
    search.setQuery('CAT')
    expect(search.results.map((r) => [r.pageId, r.nth])).toEqual([
      ['p1', 0],
      ['p1', 1],
      ['p3', 0],
      ['p3', 1],
    ])
  })

  it('starts at the current page, wraps around and asks to reveal', () => {
    const { notebook, search } = setup()
    notebook.currentPageIndex = 2
    search.setQuery('cat')
    search.step(1)
    expect(search.activeIndex).toBe(2)
    search.step(1)
    search.step(1)
    expect(search.activeIndex).toBe(0)
    expect(useViewerStore().revealRequest?.pageIndex).toBe(0)
    search.step(-1)
    expect(search.activeIndex).toBe(3)
  })

  it('follows the pages when they change, and forgets on reset', () => {
    const { notebook, search } = setup()
    search.setQuery('dog')
    search.step(1)
    notebook.board!.pages = [notebook.board!.pages[1]!, notebook.board!.pages[0]!]
    expect(search.results.map((r) => r.pageIndex)).toEqual([0])
    expect(search.activeIndex).toBe(0)
    search.reset()
    expect(search.open).toBe(false)
    expect(search.results).toEqual([])
    expect(search.texts.size).toBe(0)
  })
})
