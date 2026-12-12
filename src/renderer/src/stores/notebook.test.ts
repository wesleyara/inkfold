import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi, NotebookHandle } from '@shared/ipc'
import { createEmptyBoard, type Board } from '@shared/notebook'
import { AUTOSAVE_DELAY_MS, useNotebookStore } from './notebook'

vi.mock('@/lib/thumbnail', () => ({
  renderThumbnail: vi.fn(async () => 'data:image/png;base64,AAAA'),
  thumbnailKey: vi.fn((board: Board) => JSON.stringify(board.pages[0] ?? null)),
}))

function handle(path: string | null, board: Board = createEmptyBoard()): NotebookHandle {
  return { id: 'n1', path, board, sources: {} }
}

function blankPage(id: string): Board['pages'][number] {
  return { id, type: 'blank', template: 'plain', size: [100, 100], rotation: 0 }
}

let api: {
  [
    K in 'createNotebook' | 'openNotebook' | 'saveNotebook' | 'closeNotebook' | 'setRecentThumbnail'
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

  it('stays open when closing a changed new notebook and the save is cancelled', async () => {
    api.saveNotebook.mockResolvedValueOnce(null)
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
})
