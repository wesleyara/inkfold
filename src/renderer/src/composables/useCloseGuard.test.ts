import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { InkfoldApi } from '@shared/ipc'
import { createEmptyBoard, type Board } from '@shared/notebook'
import { useNotebookStore } from '@/stores/notebook'
import { useCloseGuard } from './useCloseGuard'

vi.mock('@/lib/thumbnail', () => ({
  renderThumbnail: vi.fn(async () => null),
  thumbnailKey: vi.fn(() => 'key'),
}))

const page: Board['pages'][number] = {
  id: 'p1',
  type: 'blank',
  template: 'plain',
  size: [100, 100],
  rotation: 0,
}

let ask: (requestId: number) => void
let api: Record<'saveNotebook' | 'replyClose', ReturnType<typeof vi.fn>>

beforeEach(() => {
  setActivePinia(createPinia())
  api = {
    saveNotebook: vi.fn(async () => ({ ok: true, path: '/file.inkfold' })),
    replyClose: vi.fn(async () => {}),
  }
  window.api = {
    ...api,
    createNotebook: vi.fn(async () => ({
      id: 'n1',
      path: null,
      board: createEmptyBoard(),
      sources: {},
    })),
    openNotebook: vi.fn(async (path: string) => ({
      ok: true,
      notebook: { id: 'n1', path, board: createEmptyBoard(), sources: {} },
    })),
    closeNotebook: vi.fn(async () => {}),
    setRecentThumbnail: vi.fn(async () => {}),
    onBeforeClose: (handler: (requestId: number) => void) => {
      ask = handler
      return () => {}
    },
  } as unknown as InkfoldApi
})

const setup = () => ({
  store: useNotebookStore(),
  guard: effectScope().run(() => useCloseGuard())!,
})

const replies = (): string[] => api.replyClose.mock.calls.map((call) => call[1] as string)

/** Sends a close request and lets the handler run. */
async function request(id = 1): Promise<void> {
  ask(id)
  await new Promise((resolve) => setTimeout(resolve))
}

describe('close guard', () => {
  it('lets the window close from the start screen', async () => {
    setup()
    await request()
    expect(replies()).toEqual(['wait', 'close'])
  })

  it('saves an edit that is still waiting for the autosave before closing', async () => {
    const { store, guard } = setup()
    await store.open('/file.inkfold')
    store.board!.pages.push(page)
    await request()
    expect(api.saveNotebook).toHaveBeenCalledTimes(1)
    expect(guard.prompting.value).toBe(false)
    expect(replies()).toEqual(['wait', 'close'])
  })

  it('waits for a save already in progress', async () => {
    const { store } = setup()
    await store.open('/file.inkfold')
    let finish!: (value: unknown) => void
    api.saveNotebook.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    store.board!.pages.push(page)
    const first = store.save()
    await request()
    finish({ ok: true, path: '/file.inkfold' })
    await first
    await new Promise((resolve) => setTimeout(resolve))
    expect(replies()).toEqual(['wait', 'close'])
    expect(store.saveState).toBe('saved')
  })

  it('asks about a never-saved notebook with changes, and can keep the window open', async () => {
    const { store, guard } = setup()
    await store.create()
    store.board!.pages.push(page)
    await request()
    expect(guard.prompting.value).toBe(true)
    await request()
    guard.cancel()
    expect(guard.prompting.value).toBe(false)
    expect(replies()).toEqual(['wait', 'wait', 'cancel'])
    expect(api.saveNotebook).not.toHaveBeenCalled()
  })

  it('closes without saving when the changes are discarded', async () => {
    const { store, guard } = setup()
    await store.create()
    store.board!.pages.push(page)
    await request()
    guard.discard()
    expect(replies()).toEqual(['wait', 'close'])
    expect(api.saveNotebook).not.toHaveBeenCalled()
  })

  it('saves from the dialog, staying there if the file picker is cancelled', async () => {
    const { store, guard } = setup()
    await store.create()
    store.board!.pages.push(page)
    await request()
    api.saveNotebook.mockResolvedValueOnce(null)
    await guard.save('Untitled')
    expect(guard.prompting.value).toBe(true)
    await guard.save('Untitled')
    expect(api.saveNotebook).toHaveBeenLastCalledWith('n1', expect.any(Object), {
      defaultName: 'Untitled',
    })
    expect(guard.prompting.value).toBe(false)
    expect(replies()).toEqual(['wait', 'close'])
  })

  it('asks instead of closing when the save fails', async () => {
    const { store, guard } = setup()
    await store.open('/file.inkfold')
    api.saveNotebook.mockResolvedValueOnce({ ok: false, message: 'EACCES' })
    store.board!.pages.push(page)
    await request()
    expect(guard.prompting.value).toBe(true)
    expect(replies()).toEqual(['wait'])
  })
})
