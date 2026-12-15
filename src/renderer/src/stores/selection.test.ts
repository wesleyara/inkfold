import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PASTE_OFFSET } from '@shared/lasso'
import type { InkfoldApi } from '@shared/ipc'
import { cropOf } from '@shared/crop'
import { createEmptyBoard, type Board, type CropObject, type StrokeObject } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'

const page = (id: string): Board['pages'][number] => ({
  id,
  type: 'blank',
  template: 'plain',
  size: [100, 100],
  rotation: 0,
})

const stroke = (id: string, tool: StrokeObject['tool'] = 'pen'): StrokeObject => ({
  id,
  type: 'stroke',
  page: 'p1',
  tool,
  color: tool === 'pen' ? '#000000' : '#ffe0668c',
  width: 2,
  points: [
    [10, 10, 0.5],
    [20, 20, 0.5],
  ],
})

const objects = (): StrokeObject[] => useNotebookStore().board!.objects as StrokeObject[]

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  const board: Board = {
    ...createEmptyBoard(),
    pages: [page('p1'), page('p2')],
    objects: [stroke('a'), stroke('b', 'highlighter'), stroke('c')],
  }
  window.api = {
    createNotebook: vi.fn(async () => ({ id: 'n1', path: null, board, sources: {} })),
    closeNotebook: vi.fn(async () => {}),
  } as unknown as InkfoldApi
  await useNotebookStore().create()
  useInkStore().tool = 'lasso'
})

describe('selection store', () => {
  it('deletes the selection, and undo brings it back selected ink and all', () => {
    const selection = useSelectionStore()
    selection.select('p1', ['a', 'b'])
    selection.remove()
    expect(objects().map((s) => s.id)).toEqual(['c'])
    expect(selection.hasSelection).toBe(false)
    useNotebookStore().undo()
    expect(objects().map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })

  it('recolors in place, as one undo step', () => {
    const selection = useSelectionStore()
    selection.select('p1', ['a', 'b'])
    selection.recolor('#ff0000')
    expect(objects().map((s) => s.color)).toEqual(['#ff0000', '#ff00008c', '#000000'])
    expect(selection.objects).toHaveLength(2)
    useNotebookStore().undo()
    expect(objects().map((s) => s.color)).toEqual(['#000000', '#ffe0668c', '#000000'])
  })

  it('pastes a copy on the same page, offset so it does not cover the original', async () => {
    const selection = useSelectionStore()
    selection.select('p1', ['a'])
    selection.copy()
    await selection.paste()
    await selection.paste()
    const added = objects().slice(3)
    expect(added.map((s) => s.points[0]![0])).toEqual([10 + PASTE_OFFSET, 10 + 2 * PASTE_OFFSET])
    expect(new Set(objects().map((s) => s.id)).size).toBe(5)
    expect(selection.objects).toEqual([added[1]])
    useNotebookStore().undo()
    expect(objects()).toHaveLength(4)
  })

  it('carries cut ink to the same place on another page', async () => {
    const notebook = useNotebookStore()
    const selection = useSelectionStore()
    selection.select('p1', ['a'])
    selection.cut()
    expect(objects()).toHaveLength(2)
    notebook.currentPageIndex = 1
    await selection.paste()
    expect(selection.pageId).toBe('p2')
    expect(selection.objects[0]).toMatchObject({ page: 'p2', points: stroke('a').points })
  })

  it('drops the selection with another tool, keeping what was copied', () => {
    const selection = useSelectionStore()
    selection.select('p1', ['a'])
    selection.copy()
    useInkStore().tool = 'pen'
    expect(selection.hasSelection).toBe(false)
    expect(selection.canPaste).toBe(true)
  })
  describe('crops', () => {
    const withSource = (): void => {
      const board = useNotebookStore().board!
      board.sources.push({ id: 's', hash: 'a'.repeat(64), name: 'a.pdf', pageCount: 4 })
      board.pages[0] = { id: 'p1', type: 'pdf', source: 's', sourcePage: 2, rotation: 0 }
    }

    it('pastes a cropped region on another page as a new object, and selects it', async () => {
      withSource()
      const notebook = useNotebookStore()
      const selection = useSelectionStore()
      selection.copyCrop(cropOf('s', 2, [10, 10, 40, 30], 'p1', 'x'), notebook.board!.pages[0]!)
      expect(selection.canPaste).toBe(true)
      notebook.currentPageIndex = 1
      await selection.paste()
      const added = objects().filter((o) => (o as unknown as CropObject).type === 'crop')
      expect(added).toHaveLength(1)
      expect(added[0]).toMatchObject({
        page: 'p2',
        source: 's',
        sourcePage: 2,
        rect: [10, 10, 40, 30],
      })
      expect(added[0]!.id).not.toBe('x')
      expect(selection.pageId).toBe('p2')
      notebook.undo()
      expect(objects().some((o) => (o as unknown as CropObject).type === 'crop')).toBe(false)
    })

    it('does not paste into a notebook that lacks the source PDF', async () => {
      withSource()
      const notebook = useNotebookStore()
      const selection = useSelectionStore()
      selection.copyCrop(cropOf('s', 2, [10, 10, 40, 30], 'p1', 'x'), notebook.board!.pages[0]!)
      // Same id, other bytes: another notebook's source.
      notebook.board!.sources[0]!.hash = 'b'.repeat(64)
      notebook.currentPageIndex = 1
      await selection.paste()
      expect(objects()).toHaveLength(3)
    })

    it('is left as it is by recolor', () => {
      withSource()
      const notebook = useNotebookStore()
      notebook.addStrokes('Paste ink', [cropOf('s', 2, [0, 0, 20, 20], 'p2', 'k')])
      const selection = useSelectionStore()
      selection.select('p2', ['k'])
      selection.recolor('#ff0000')
      expect(objects().at(-1)).toMatchObject({ id: 'k', type: 'crop' })
    })
  })
})
