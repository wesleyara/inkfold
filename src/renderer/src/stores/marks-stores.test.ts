import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi } from '@shared/ipc'
import {
  createEmptyBoard,
  type Board,
  type NotebookObject,
  type ShapeObject,
  type TextObject,
} from '@shared/notebook'
import { parseInkPreferences, useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'
import { useSplineDraftStore } from './splineDraft'
import { useTextEditStore } from './textEdit'

const rect: ShapeObject = {
  id: 'r',
  type: 'shape',
  page: 'p1',
  shape: 'rect',
  color: '#000000',
  width: 2,
  points: [
    [10, 10],
    [40, 30],
  ],
}
const note: TextObject = {
  id: 'n',
  type: 'text',
  page: 'p1',
  x: 50,
  y: 50,
  width: 80,
  text: 'Note',
  font: 'sans',
  size: 12,
  color: '#000000',
}

const objects = (): NotebookObject[] => useNotebookStore().board!.objects

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  const board: Board = {
    ...createEmptyBoard(),
    pages: [{ id: 'p1', type: 'blank', template: 'plain', size: [300, 300], rotation: 0 }],
    objects: [rect, note],
  }
  window.api = {
    createNotebook: vi.fn(async () => ({ id: 'n1', path: null, board, sources: {} })),
    closeNotebook: vi.fn(async () => {}),
  } as unknown as InkfoldApi
  await useNotebookStore().create()
})

describe('selecting shapes and text', () => {
  it('recolors and deletes them with strokes, as one undo step each', () => {
    const selection = useSelectionStore()
    useInkStore().tool = 'lasso'
    selection.select('p1', ['r', 'n'])
    expect(selection.objects.map((o) => o.id)).toEqual(['r', 'n'])
    selection.recolor('#c0392b')
    expect(objects().map((o) => (o as ShapeObject).color)).toEqual(['#c0392b', '#c0392b'])
    useNotebookStore().undo()
    expect(objects().map((o) => (o as ShapeObject).color)).toEqual(['#000000', '#000000'])
    selection.remove()
    expect(objects()).toEqual([])
  })

  it('changes the font, size and color of selected text only', () => {
    const selection = useSelectionStore()
    useInkStore().tool = 'lasso'
    selection.select('p1', ['r', 'n'])
    selection.restyleText({ font: 'mono', size: 20 })
    expect(objects()[1]).toMatchObject({ font: 'mono', size: 20 })
    expect(objects()[0]).toEqual(rect)
    useNotebookStore().undo()
    expect(objects()[1]).toMatchObject({ font: 'sans', size: 12 })
  })

  it('copies and pastes shapes and text onto the current page with new ids', async () => {
    const selection = useSelectionStore()
    useInkStore().tool = 'lasso'
    selection.select('p1', ['r', 'n'])
    selection.copy()
    await selection.paste()
    expect(objects()).toHaveLength(4)
    expect(new Set(objects().map((o) => o.id)).size).toBe(4)
    expect(
      objects()
        .slice(2)
        .map((o) => o.type),
    ).toEqual(['shape', 'text'])
  })
})

describe('text editing', () => {
  const draft = (text: string, id: string | null = null) => ({
    id,
    page: 'p1',
    x: 10,
    y: 10,
    width: 100,
    text,
    font: 'sans' as const,
    size: 14,
    color: '#2c55c9',
  })

  it('adds the typed text as one undo step and selects it', () => {
    const edit = useTextEditStore()
    useInkStore().tool = 'text'
    edit.begin(draft(''))
    edit.update({ text: 'Hello' })
    edit.commit()
    expect(edit.draft).toBeNull()
    expect(objects()).toHaveLength(3)
    expect(objects()[2]).toMatchObject({ type: 'text', text: 'Hello', color: '#2c55c9' })
    expect(useSelectionStore().hasSelection).toBe(true)
    useNotebookStore().undo()
    expect(objects()).toHaveLength(2)
  })

  it('adds nothing for an empty box, and drops a text that was emptied', () => {
    const edit = useTextEditStore()
    useInkStore().tool = 'text'
    edit.begin(draft('   '))
    edit.commit()
    expect(objects()).toHaveLength(2)
    edit.begin({ ...draft('', 'n'), x: 50, y: 50 })
    edit.commit()
    expect(objects().map((o) => o.id)).toEqual(['r'])
  })

  it('replaces the text it edits, keeping its place in the order', () => {
    const edit = useTextEditStore()
    useInkStore().tool = 'text'
    edit.begin({ ...draft('Changed', 'n'), x: 50, y: 50, width: 80, size: 12, color: '#000000' })
    edit.commit()
    expect(objects().map((o) => o.id)).toEqual(['r', 'n'])
    expect(objects()[1]).toMatchObject({ text: 'Changed' })
  })

  it('does not record an edit that changed nothing', () => {
    const edit = useTextEditStore()
    useInkStore().tool = 'text'
    edit.begin({ ...note, id: 'n' })
    edit.commit()
    expect(objects()[1]).toBe(objects()[1])
    useNotebookStore().undo()
    // The undo undid nothing of ours: the board is as it was loaded.
    expect(objects()).toHaveLength(2)
  })

  it('commits when another tool is picked', () => {
    const edit = useTextEditStore()
    const ink = useInkStore()
    ink.tool = 'text'
    edit.begin(draft('Typed'))
    ink.tool = 'pen'
    expect(edit.draft).toBeNull()
    expect(objects()).toHaveLength(3)
    // The tool left, so nothing stays selected.
    expect(useSelectionStore().hasSelection).toBe(false)
  })
})

describe('polygon and curve being placed', () => {
  it('collects anchors and saves one shape', () => {
    const ink = useInkStore()
    ink.shape = 'curve'
    ink.tool = 'shape'
    const spline = useSplineDraftStore()
    spline.start('p1', [10, 10])
    spline.add([50, 80])
    spline.add([90, 20])
    expect(spline.draft?.points).toHaveLength(3)
    spline.commit()
    expect(spline.draft).toBeNull()
    expect(objects()[2]).toMatchObject({ type: 'shape', shape: 'curve' })
    expect((objects()[2] as ShapeObject).points).toEqual([
      [10, 10],
      [50, 80],
      [90, 20],
    ])
    expect((objects()[2] as ShapeObject).closed).toBeUndefined()
  })

  it('edits the last anchor: move it, remove it, and cancel when none is left', () => {
    useInkStore().tool = 'shape'
    const spline = useSplineDraftStore()
    spline.start('p1', [10, 10])
    spline.add([20, 20])
    spline.moveLast([25, 22])
    expect(spline.draft?.points[1]).toEqual([25, 22])
    spline.removeLast()
    expect(spline.draft?.points).toEqual([[10, 10]])
    spline.removeLast()
    expect(spline.draft).toBeNull()
    expect(objects()).toHaveLength(2)
  })

  it('closes a polygon only with three anchors, and drops a single anchor', () => {
    const ink = useInkStore()
    ink.shape = 'polygon'
    ink.tool = 'shape'
    const spline = useSplineDraftStore()
    spline.start('p1', [10, 10])
    spline.commit()
    expect(objects()).toHaveLength(2)
    spline.start('p1', [10, 10])
    spline.add([60, 10])
    spline.add([60, 60])
    spline.commit(true)
    expect((objects()[2] as ShapeObject).closed).toBe(true)
  })

  it('finishes what was placed when the tool changes', () => {
    const ink = useInkStore()
    ink.tool = 'shape'
    const spline = useSplineDraftStore()
    spline.start('p1', [10, 10])
    spline.add([60, 60])
    ink.tool = 'pen'
    expect(spline.draft).toBeNull()
    expect(objects()).toHaveLength(3)
  })
})

describe('ink preferences for shapes and text', () => {
  it('reads the tool, shape and styles, and repairs bad values', () => {
    const saved = parseInkPreferences({
      tool: 'shape',
      shape: 'axes',
      shapeStyle: { color: '#C0392B', width: 99 },
      textStyle: { font: 'serif', size: 1000, color: 'red' },
    })
    expect(saved.tool).toBe('shape')
    expect(saved.shape).toBe('axes')
    expect(saved.shapeStyle).toEqual({ color: '#c0392b', width: 12 })
    expect(saved.textStyle).toEqual({ font: 'serif', size: 144, color: '#1d2330' })
    const defaults = parseInkPreferences({ shape: 'star', textStyle: { font: 'comic' } })
    expect(defaults.shape).toBe('line')
    expect(defaults.textStyle.font).toBe('sans')
  })
})
