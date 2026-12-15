import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PASTE_OFFSET } from '@shared/lasso'
import type { InkfoldApi } from '@shared/ipc'
import { createEmptyBoard, type Board, type StrokeObject } from '@shared/notebook'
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
})
