import { describe, expect, it } from 'vitest'
import type { NotebookPage } from '@shared/notebook'
import { PAGE_PRESETS } from '@shared/page-template'
import { displayedSizes } from './useViewerContext'

const pdf = (id: string, rotation: 0 | 90 = 0): NotebookPage => ({
  id,
  type: 'pdf',
  source: 's',
  sourcePage: 1,
  rotation,
})

describe('displayedSizes', () => {
  it('applies each page rotation to its size', () => {
    const sizes = displayedSizes([pdf('a'), pdf('b', 90)], () => [100, 200])
    expect(sizes).toEqual([
      [100, 200],
      [200, 100],
    ])
  })

  it('borrows the closest known size before a page still loading, or A4', () => {
    const known: Record<string, [number, number]> = { b: [300, 400] }
    const sizes = displayedSizes([pdf('a'), pdf('b'), pdf('c')], (p) => known[p.id] ?? null)
    expect(sizes).toEqual([[...PAGE_PRESETS.a4], [300, 400], [300, 400]])
  })
})
