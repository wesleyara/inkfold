import type { PDFDocumentProxy } from 'pdfjs-dist'
import { describe, expect, it } from 'vitest'
import { readOutline } from './pdf-outline'

const item = (title: string, dest: unknown, items: unknown[] = [], count?: number) => ({
  title,
  dest,
  items,
  count,
})

const fake = (outline: unknown): PDFDocumentProxy =>
  ({
    numPages: 3,
    getOutline: async () => outline,
    getDestination: async (name: string) => (name === 'named' ? [{ num: 2 }] : null),
    getPageIndex: async (ref: { num: number }) => {
      if (ref.num > 2) throw new Error('not a page')
      return ref.num
    },
  }) as unknown as PDFDocumentProxy

describe('readOutline', () => {
  it('resolves explicit, named and numeric destinations', async () => {
    const outline = [
      item('Ref', [{ num: 0 }], [item('Named', 'named')], -1),
      item('Number', [1]),
      item('Web', null),
      item('Missing', 'gone'),
      item('Broken', [{ num: 9 }]),
    ]
    expect(await readOutline(fake(outline))).toEqual([
      { title: 'Ref', page: 1, collapsed: true, children: [{ title: 'Named', page: 3 }] },
      { title: 'Number', page: 2 },
      { title: 'Web', page: null },
      { title: 'Missing', page: null },
      { title: 'Broken', page: null },
    ])
  })

  it('is empty for a PDF without an outline', async () => {
    expect(await readOutline(fake(null))).toEqual([])
  })
})
