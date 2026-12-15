import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi } from '@shared/ipc'
import { createEmptyBoard, type Board, type StrokeObject, type TextObject } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'

const stroke = (id: string): StrokeObject => ({
  id,
  type: 'stroke',
  page: 'p1',
  tool: 'pen',
  color: '#000000',
  width: 2,
  points: [[10, 10, 0.5]],
})

const text: TextObject = {
  id: 't',
  type: 'text',
  page: 'p1',
  x: 0,
  y: 0,
  width: 50,
  text: 'a',
  font: 'sans',
  size: 12,
  color: '#000000',
}

const notebook = () => useNotebookStore()
const layers = () => notebook().board!.pages[0]!.layers
const on = () => notebook().board!.objects.map((o) => [o.id, o.layer])

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  const board: Board = {
    ...createEmptyBoard(),
    pages: [{ id: 'p1', type: 'blank', template: 'plain', size: [100, 100], rotation: 0 }],
    objects: [stroke('a'), text],
  }
  window.api = {
    createNotebook: vi.fn(async () => ({ id: 'n1', path: null, board, sources: {} })),
    closeNotebook: vi.fn(async () => {}),
  } as unknown as InkfoldApi
  await notebook().create()
})

describe('page layers', () => {
  it('draws on the layer it adds, and undo takes the layer away', () => {
    notebook().addLayer('p1')
    notebook().addStroke(stroke('b'))
    expect(layers()).toEqual([{ id: 'layer-1' }, { id: 'layer-2' }])
    expect(on().at(-1)).toEqual(['b', 'layer-2'])
    notebook().undo()
    notebook().undo()
    expect(layers()).toBeUndefined()
    // The layer that was active is gone: drawing goes back to what is there.
    notebook().addStroke(stroke('c'))
    expect(on().at(-1)).toEqual(['c', undefined])
  })

  it('takes nothing new while the active layer is hidden or locked', () => {
    for (const flag of ['hidden', 'locked'] as const) {
      notebook().toggleLayer('p1', 'layer-1', flag)
      notebook().addStroke(stroke(flag))
      expect(notebook().addStrokes('Paste ink', [stroke(`${flag}-2`)])).toEqual([])
      expect(notebook().board!.objects).toHaveLength(2)
      notebook().undo()
      expect(layers()).toBeUndefined()
    }
  })

  it('keeps the layer of an edited object, even one rebuilt from scratch', () => {
    notebook().addLayer('p1')
    notebook().addStrokes('Add text', [{ ...text, id: 'u' }])
    notebook().editStrokes('Edit text', new Map([['u', [{ ...text, id: 'u', text: 'b' }]]]))
    expect(on().at(-1)).toEqual(['u', 'layer-2'])
  })

  it('selects only what is on the active layer while it can be changed', () => {
    useInkStore().tool = 'lasso'
    const selection = useSelectionStore()
    selection.select('p1', ['a'])
    expect(selection.objects).toHaveLength(1)
    notebook().toggleLayer('p1', 'layer-1', 'locked')
    expect(selection.objects).toHaveLength(0)
    notebook().toggleLayer('p1', 'layer-1', 'locked')
    notebook().addLayer('p1')
    expect(selection.objects).toHaveLength(0)
  })

  it('pastes onto the active layer, not the one copied from', async () => {
    useInkStore().tool = 'lasso'
    const selection = useSelectionStore()
    selection.select('p1', ['a'])
    selection.copy()
    notebook().addLayer('p1')
    await selection.paste()
    expect(on().at(-1)![1]).toBe('layer-2')
  })

  it('renames, reorders and deletes with what is on the layer', () => {
    notebook().addLayer('p1')
    notebook().addStroke(stroke('b'))
    notebook().renameLayer('p1', 'layer-2', ' Answers ')
    notebook().moveLayer('p1', 'layer-2', -1)
    expect(layers()).toEqual([{ id: 'layer-2', name: 'Answers' }, { id: 'layer-1' }])
    notebook().deleteLayer('p1', 'layer-1')
    expect(on()).toEqual([['b', 'layer-2']])
    // The last layer stays.
    notebook().deleteLayer('p1', 'layer-2')
    expect(layers()).toHaveLength(1)
    notebook().undo()
    expect(on()).toHaveLength(3)
  })

  it('does not delete a locked layer', () => {
    notebook().addLayer('p1')
    notebook().toggleLayer('p1', 'layer-1', 'locked')
    notebook().deleteLayer('p1', 'layer-1')
    expect(layers()).toHaveLength(2)
  })
})
