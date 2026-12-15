import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi, NotebookHandle } from '@shared/ipc'
import { createEmptyBoard, type Board, type StrokeObject } from '@shared/notebook'
import { AUTOSAVE_DELAY_MS, useNotebookStore } from './notebook'
import { usePreferencesStore } from './preferences'

vi.mock('@/lib/thumbnail', () => ({
  renderThumbnail: vi.fn(async () => 'data:image/png;base64,AAAA'),
  thumbnailKey: vi.fn((board: Board) => JSON.stringify(board.pages[0] ?? null)),
}))

function handle(path: string | null, board: Board = createEmptyBoard()): NotebookHandle {
  return { id: 'n1', path, board, sources: {}, assets: {} }
}

function blankPage(id: string): Board['pages'][number] {
  return { id, type: 'blank', template: 'plain', size: [100, 100], rotation: 0 }
}

let api: {
  [
    K in
      | 'createNotebook'
      | 'openNotebook'
      | 'saveNotebook'
      | 'closeNotebook'
      | 'setRecentThumbnail'
      | 'addNotebookSource'
  ]: ReturnType<typeof vi.fn>
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  api = {
    createNotebook: vi.fn(async () => handle(null)),
    openNotebook: vi.fn(async (path: string) => ({ ok: true, notebook: handle(path) })),
    saveNotebook: vi.fn(async (_id: string, _board: Board, options?: { saveAs?: boolean }) => ({
      ok: true,
      path: options?.saveAs ? '/new.inkfold' : '/file.inkfold',
    })),
    closeNotebook: vi.fn(async () => {}),
    setRecentThumbnail: vi.fn(async () => {}),
    addNotebookSource: vi.fn(async (_id: string, bytes: Uint8Array) =>
      `${bytes[0]}`.padEnd(64, '0'),
    ),
  }
  window.api = api as unknown as InkfoldApi
})

afterEach(() => vi.useRealTimers())

describe('notebook store', () => {
  it('opens a notebook without marking it as changed', async () => {
    const store = useNotebookStore()
    expect(await store.open('/a/Physics.inkfold')).toBe(true)
    expect(store.isOpen).toBe(true)
    expect(store.name).toBe('Physics')
    expect(store.saveState).toBe('saved')
  })

  it('keeps the start screen and reports why a file could not be opened', async () => {
    api.openNotebook.mockResolvedValueOnce({ ok: false, error: 'corrupt', path: '/bad.inkfold' })
    const store = useNotebookStore()
    expect(await store.open('/bad.inkfold')).toBe(false)
    expect(store.isOpen).toBe(false)
    expect(store.openError).toEqual({ code: 'corrupt', path: '/bad.inkfold' })
    store.clearOpenError()
    expect(store.openError).toBeNull()
  })

  it('does nothing when the open dialog is cancelled', async () => {
    api.openNotebook.mockResolvedValueOnce(null)
    const store = useNotebookStore()
    expect(await store.open()).toBe(false)
    expect(store.openError).toBeNull()
  })

  it('autosaves a saved notebook once the edits stop', async () => {
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'))
    expect(store.saveState).toBe('dirty')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    store.board!.pages.push(blankPage('p2'))
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    expect(api.saveNotebook).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.saveNotebook).toHaveBeenCalledTimes(1)
    const [, sent] = api.saveNotebook.mock.calls[0] as [string, Board]
    expect(sent.pages.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(store.saveState).toBe('saved')
  })

  it('never autosaves a notebook that has no file yet', async () => {
    const store = useNotebookStore()
    await store.create()
    store.board!.pages.push(blankPage('p1'))
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 3)
    expect(api.saveNotebook).not.toHaveBeenCalled()
    expect(store.saveState).toBe('dirty')
  })

  it('saves a new notebook to the chosen file and refreshes its thumbnail', async () => {
    const store = useNotebookStore()
    await store.create()
    store.board!.pages.push(blankPage('p1'))
    expect(await store.save({ defaultName: 'Untitled' })).toBe(true)
    expect(api.saveNotebook).toHaveBeenCalledWith('n1', expect.any(Object), {
      defaultName: 'Untitled',
    })
    expect(store.path).toBe('/file.inkfold')
    expect(store.saveState).toBe('saved')
    await vi.runAllTimersAsync()
    expect(api.setRecentThumbnail).toHaveBeenCalledWith('/file.inkfold', expect.any(String))
  })

  it('stays dirty when edits arrive during a save', async () => {
    let finish: (value: unknown) => void = () => {}
    api.saveNotebook.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'))
    const saving = store.save()
    expect(store.saveState).toBe('saving')
    store.board!.pages.push(blankPage('p2'))
    finish({ ok: true, path: '/file.inkfold' })
    await saving
    expect(store.saveState).toBe('dirty')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)
    expect(api.saveNotebook).toHaveBeenCalledTimes(2)
    expect(store.saveState).toBe('saved')
  })

  it('reports a failed save and keeps the changes', async () => {
    api.saveNotebook.mockResolvedValueOnce({ ok: false, message: 'EACCES' })
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'))
    expect(await store.save()).toBe(false)
    expect(store.saveState).toBe('error')
    expect(store.saveError).toBe('EACCES')
    expect(store.board!.pages).toHaveLength(1)
  })

  it('save as switches to the new file', async () => {
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    expect(await store.save({ saveAs: true })).toBe(true)
    expect(store.path).toBe('/new.inkfold')
  })

  it('closes after saving pending changes', async () => {
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'))
    expect(await store.close()).toBe(true)
    expect(api.saveNotebook).toHaveBeenCalledTimes(1)
    expect(api.closeNotebook).toHaveBeenCalledWith('n1')
    expect(store.isOpen).toBe(false)
    // the pending autosave was dropped with the session
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2)
    expect(api.saveNotebook).toHaveBeenCalledTimes(1)
  })

  it('stays open when closing a changed new notebook and the user keeps it', async () => {
    const store = useNotebookStore()
    await store.create()
    store.board!.pages.push(blankPage('p1'))
    expect(await store.close()).toBe(false)
    expect(store.isOpen).toBe(true)
    expect(store.saveState).toBe('dirty')
  })

  it('finishes the thumbnail of a notebook before closing it', async () => {
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'))
    await store.save()
    await store.close()
    expect(api.setRecentThumbnail).toHaveBeenLastCalledWith('/file.inkfold', expect.any(String))
  })

  it('closes an unchanged notebook without saving', async () => {
    const store = useNotebookStore()
    await store.create()
    expect(await store.close()).toBe(true)
    expect(api.saveNotebook).not.toHaveBeenCalled()
  })

  it('imports picked pages after the current page and marks the notebook as changed', async () => {
    const store = useNotebookStore()
    await store.open('/file.inkfold')
    store.board!.pages.push(blankPage('p1'), blankPage('p2'))
    store.currentPageIndex = 0
    const bytes = new Uint8Array([7, 1, 2])
    const first = await store.importPdfPages(
      [
        { name: 'a.pdf', bytes, pageCount: 4, pages: [2, 4] },
        { name: 'skipped.pdf', bytes: new Uint8Array([9]), pageCount: 1, pages: [] },
      ],
      'after',
    )
    expect(first).toBe(1)
    expect(api.addNotebookSource).toHaveBeenCalledTimes(1)
    expect(store.board!.pages.map((p) => (p.type === 'pdf' ? p.sourcePage : p.id))).toEqual([
      'p1',
      2,
      4,
      'p2',
    ])
    expect(store.board!.sources).toHaveLength(1)
    expect(store.sources[store.board!.sources[0]!.hash]).toBe(bytes)
    expect(store.currentPageIndex).toBe(1)
    expect(store.saveState).toBe('dirty')
  })

  it('imports nothing when no pages are selected', async () => {
    const store = useNotebookStore()
    await store.create()
    const result = await store.importPdfPages(
      [{ name: 'a.pdf', bytes: new Uint8Array([1]), pageCount: 1, pages: [] }],
      'end',
    )
    expect(result).toBeNull()
    expect(api.addNotebookSource).not.toHaveBeenCalled()
    expect(store.saveState).toBe('saved')
  })

  describe('blank pages', () => {
    it('adds a page after the current one, inheriting the size of its neighbor', async () => {
      const store = useNotebookStore()
      await store.open('/file.inkfold')
      store.board!.pages.push(
        { id: 'a', type: 'blank', template: 'plain', size: [300, 400], rotation: 0 },
        { id: 'b', type: 'blank', template: 'plain', size: [100, 100], rotation: 0 },
      )
      const index = await store.insertBlankPage(
        { template: 'grid', size: 'inherit', background: '#ffffff', spacing: 20 },
        'after',
      )
      expect(index).toBe(1)
      expect(store.currentPageIndex).toBe(1)
      expect(store.board!.pages.map((p) => p.id)[0]).toBe('a')
      expect(store.board!.pages[1]).toMatchObject({
        type: 'blank',
        template: 'grid',
        size: [300, 400],
      })
      expect(store.board!.pages).toHaveLength(3)
      expect(store.saveState).toBe('dirty')
    })

    it('uses a turned page as it is shown, and A4 for an empty notebook', async () => {
      const store = useNotebookStore()
      await store.create()
      await store.insertBlankPage(store.blankPageOptions, 'end')
      expect(store.board!.pages[0]).toMatchObject({ size: [595.28, 841.89] })
      store.board!.pages[0] = {
        id: 'r',
        type: 'blank',
        template: 'plain',
        size: [200, 100],
        rotation: 90,
      }
      await store.insertBlankPage(store.blankPageOptions, 'end')
      expect(store.board!.pages[1]).toMatchObject({ size: [100, 200] })
    })

    it('remembers the dialog options only, and keeps them out of the quick add', async () => {
      const store = useNotebookStore()
      await store.create()
      const options = {
        template: 'dotted',
        size: 'letter',
        background: '#fff8e1',
        spacing: 15,
      } as const
      await store.insertBlankPage(options, 'end', { remember: true })
      await store.addBlankPageQuick()
      await store.addBlankPageQuick('millimeter')
      expect(store.board!.preferences['blankPage']).toEqual(options)
      expect(store.board!.pages.map((p) => (p.type === 'blank' ? p.template : p.type))).toEqual([
        'dotted',
        'plain',
        'millimeter',
      ])
      // The quick add copies the neighbor's size, not the dialog's paper.
      expect(store.board!.pages[1]).toMatchObject({ size: [612, 792], background: '#ffffff' })
      expect(store.currentPageIndex).toBe(2)
    })

    it('uses the default template of the app in the quick add, after the page asked', async () => {
      const store = useNotebookStore()
      await store.create()
      await store.addBlankPageQuick('lined')
      await store.addBlankPageQuick('lined')
      usePreferencesStore().blankTemplate = 'grid'
      expect(await store.addBlankPageQuick(undefined, 0)).toBe(1)
      expect(store.board!.pages[1]).toMatchObject({ template: 'grid' })
    })

    it('does nothing without an open notebook', async () => {
      const store = useNotebookStore()
      expect(await store.addBlankPageQuick()).toBeNull()
    })
  })
  describe('page operations', () => {
    async function withPages(...ids: string[]) {
      const store = useNotebookStore()
      await store.open('/file.inkfold')
      store.board!.pages.push(...ids.map(blankPage))
      return store
    }
    const order = (store: ReturnType<typeof useNotebookStore>) =>
      store.board!.pages.map((p) => p.id)

    it('reorders pages, and undo/redo bring the order back', async () => {
      const store = await withPages('a', 'b', 'c', 'd')
      store.movePages(['c', 'd'], 0)
      expect(order(store)).toEqual(['c', 'd', 'a', 'b'])
      expect(store.currentPageIndex).toBe(0)
      expect(store.selection).toEqual(['c', 'd'])
      expect(store.canUndo).toBe(true)

      expect(store.undo()).toBe(true)
      expect(order(store)).toEqual(['a', 'b', 'c', 'd'])
      expect(store.canRedo).toBe(true)
      expect(store.redo()).toBe(true)
      expect(order(store)).toEqual(['c', 'd', 'a', 'b'])
    })

    it('does not record a move that changes nothing', async () => {
      const store = await withPages('a', 'b')
      store.movePages(['a'], 0)
      expect(store.canUndo).toBe(false)
      store.movePagesBy(['a'], -1)
      expect(store.canUndo).toBe(false)
      store.movePagesBy(['a'], 1)
      expect(order(store)).toEqual(['b', 'a'])
      expect(store.currentPageIndex).toBe(1)
    })

    it('duplicates pages with their strokes and selects the copies', async () => {
      const store = await withPages('a', 'b')
      store.board!.objects.push({
        id: 's',
        type: 'stroke',
        page: 'a',
        tool: 'pen',
        color: '#000000',
        width: 1,
        points: [[0, 0, 1]],
      })
      store.duplicatePages(['a'])
      const copy = store.board!.pages[1]!
      expect(order(store)).toEqual(['a', copy.id, 'b'])
      expect(store.board!.objects.map((o) => o.page)).toEqual(['a', copy.id])
      expect(store.selection).toEqual([copy.id])
      expect(store.currentPageIndex).toBe(1)
      store.undo()
      expect(order(store)).toEqual(['a', 'b'])
      expect(store.board!.objects).toHaveLength(1)
    })

    it('deletes pages with their strokes; undo restores both and the current page', async () => {
      const store = await withPages('a', 'b', 'c')
      store.board!.objects.push({ id: 'x', type: 'sticker', page: 'b' })
      store.currentPageIndex = 1
      store.deletePages(['b'])
      expect(order(store)).toEqual(['a', 'c'])
      expect(store.board!.objects).toEqual([])
      expect(store.currentPageIndex).toBe(1)
      store.undo()
      expect(order(store)).toEqual(['a', 'b', 'c'])
      expect(store.board!.objects).toHaveLength(1)
      expect(store.currentPageIndex).toBe(1)
    })

    it('deleting the last page moves to the new last page', async () => {
      const store = await withPages('a', 'b')
      store.currentPageIndex = 1
      store.deletePages(['b'])
      expect(store.currentPageIndex).toBe(0)
      store.deletePages(['a'])
      expect(store.board!.pages).toEqual([])
    })

    it('rotates pages both ways and undoes it', async () => {
      const store = await withPages('a', 'b')
      store.rotatePages(['a', 'b'], 90)
      store.rotatePages(['b'], 90)
      expect(store.board!.pages.map((p) => p.rotation)).toEqual([90, 180])
      store.rotatePages(['a'], -90)
      expect(store.board!.pages[0]!.rotation).toBe(0)
      store.undo()
      store.undo()
      expect(store.board!.pages.map((p) => p.rotation)).toEqual([90, 90])
    })

    it('marks the notebook changed, so the edit autosaves', async () => {
      const store = await withPages('a', 'b')
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)
      api.saveNotebook.mockClear()
      store.movePages(['b'], 0)
      expect(store.saveState).toBe('dirty')
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)
      const [, sent] = api.saveNotebook.mock.calls[0] as [string, Board]
      expect(sent.pages.map((p) => p.id)).toEqual(['b', 'a'])
      store.undo()
      expect(store.saveState).toBe('dirty')
    })

    it('targets the selection only while it includes the current page', async () => {
      const store = await withPages('a', 'b', 'c')
      store.selectPages(['c', 'a'])
      expect(store.selection).toEqual(['a', 'c'])
      store.currentPageIndex = 0
      expect(store.targetPageIds()).toEqual(['a', 'c'])
      store.currentPageIndex = 1
      expect(store.targetPageIds()).toEqual(['b'])
    })

    it('records imports and blank pages too', async () => {
      const store = await withPages('a')
      await store.addBlankPageQuick()
      expect(store.board!.pages).toHaveLength(2)
      store.undo()
      expect(order(store)).toEqual(['a'])
      store.redo()
      expect(store.board!.pages).toHaveLength(2)
    })

    it('starts every notebook with an empty history', async () => {
      const store = await withPages('a', 'b')
      store.movePages(['b'], 0)
      await store.open('/other.inkfold')
      expect(store.canUndo).toBe(false)
      expect(store.selection).toEqual([])
      expect(store.undo()).toBe(false)
    })
  })

  describe('ink', () => {
    const stroke = (id: string, page = 'a'): StrokeObject => ({
      id,
      type: 'stroke',
      page,
      tool: 'pen',
      color: '#000000',
      width: 1,
      points: [[0, 0, 0.5]],
    })
    async function withPage() {
      const store = useNotebookStore()
      await store.open('/file.inkfold')
      store.board!.pages.push(blankPage('a'))
      return store
    }
    const strokeIds = (store: ReturnType<typeof useNotebookStore>) =>
      store.board!.objects.map((o) => o.id)

    it('undoes and redoes strokes one at a time, without a limit', async () => {
      const store = await withPage()
      for (let i = 0; i < 250; i += 1) store.addStroke(stroke(`s${i}`))
      expect(strokeIds(store)).toHaveLength(250)
      while (store.canUndo) store.undo()
      expect(strokeIds(store)).toEqual([])
      store.redo()
      store.redo()
      expect(strokeIds(store)).toEqual(['s0', 's1'])
    })

    it('ignores a stroke on a page that is gone', async () => {
      const store = await withPage()
      store.addStroke(stroke('s', 'deleted'))
      expect(strokeIds(store)).toEqual([])
      expect(store.canUndo).toBe(false)
    })

    it('records an eraser gesture as one step', async () => {
      const store = await withPage()
      store.addStroke(stroke('s1'))
      store.addStroke(stroke('s2'))
      store.addStroke(stroke('s3'))
      store.eraseStrokes(
        new Map([
          ['s1', []],
          ['s2', [stroke('piece')]],
        ]),
      )
      expect(strokeIds(store)).toEqual(['piece', 's3'])
      store.undo()
      expect(strokeIds(store)).toEqual(['s1', 's2', 's3'])
      store.redo()
      expect(strokeIds(store)).toEqual(['piece', 's3'])
    })

    it('keeps draw and page edits in one history', async () => {
      const store = await withPage()
      store.addStroke(stroke('s1'))
      store.deletePages(['a'])
      store.undo()
      expect(strokeIds(store)).toEqual(['s1'])
      store.undo()
      expect(strokeIds(store)).toEqual([])
      store.redo()
      store.redo()
      expect(store.board!.pages).toEqual([])
      expect(strokeIds(store)).toEqual([])
    })

    it('autosaves a new stroke', async () => {
      const store = await withPage()
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)
      api.saveNotebook.mockClear()
      store.addStroke(stroke('s1'))
      expect(store.saveState).toBe('dirty')
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)
      const [, sent] = api.saveNotebook.mock.calls[0] as [string, Board]
      expect(sent.objects.map((o) => o.id)).toEqual(['s1'])
    })
  })
})
