import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecentNotebook } from '@shared/ipc'
import { useRecentsStore } from './recents'

const entry = (name: string): RecentNotebook => ({
  path: `/n/${name}.inkfold`,
  name,
  lastOpenedAt: '2026-03-04T10:20:00.000Z',
  thumbnail: null,
  exists: true,
})

const api = {
  listRecents: vi.fn(async () => [entry('Math')]),
  removeRecent: vi.fn(async () => {}),
  renameNotebook: vi.fn(async () => ({ ok: true, path: '/n/Math.inkfold' })),
  duplicateNotebook: vi.fn(async () => ({ ok: true, path: '/n/Copy.inkfold' })),
  trashNotebook: vi.fn(async () => ({ ok: false, error: 'failed' })),
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('api', api)
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

describe('recents store', () => {
  it('reloads the list after each file action, even a failed one', async () => {
    const recents = useRecentsStore()
    await recents.rename('/n/Physics.inkfold', 'Math')
    expect(api.renameNotebook).toHaveBeenCalledWith('/n/Physics.inkfold', 'Math')
    await recents.duplicate('/n/Math.inkfold', 'Copy')
    expect(await recents.trash('/n/Math.inkfold')).toEqual({ ok: false, error: 'failed' })
    expect(api.listRecents).toHaveBeenCalledTimes(3)
    expect(recents.items.map((item) => item.name)).toEqual(['Math'])
  })

  it('removes an entry from the list without touching the file', async () => {
    const recents = useRecentsStore()
    await recents.refresh()
    await recents.remove('/n/Math.inkfold')
    expect(recents.items).toEqual([])
    expect(api.removeRecent).toHaveBeenCalledWith('/n/Math.inkfold')
    expect(api.trashNotebook).not.toHaveBeenCalled()
  })
})
