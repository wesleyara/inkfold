import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyBoard } from '@shared/notebook'
import { createNotebookService } from './notebook-service'
import { createRecentActions } from './recent-actions'
import { createRecentsStore } from './recents'

const thumbnail = 'data:image/png;base64,AAAA'

let dir: string
let path: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-actions-'))
  path = join(dir, 'Physics.inkfold')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

async function setup() {
  const recents = createRecentsStore(join(dir, 'recents.json'))
  const notebooks = createNotebookService()
  const { id } = notebooks.create()
  await notebooks.save(id, createEmptyBoard(), path)
  await recents.touch(path)
  await recents.setThumbnail(path, thumbnail)
  const system = {
    trash: vi.fn(async (target: string) => rmSync(target)),
    reveal: vi.fn(),
    copy: vi.fn(),
  }
  const actions = createRecentActions({ recents, notebooks, ...system })
  return { actions, recents, notebooks, id, system }
}

describe('recent actions', () => {
  it('renames the file, the list entry and the path of the open notebook', async () => {
    const { actions, recents, notebooks, id } = await setup()
    const target = join(dir, 'Math.inkfold')
    expect(await actions.rename(path, 'Math')).toEqual({ ok: true, path: target })
    expect(await recents.list()).toMatchObject([
      { path: target, name: 'Math', thumbnail, exists: true },
    ])
    expect(notebooks.pathOf(id)).toBe(target)
  })

  it('keeps everything when the new name is taken', async () => {
    const { actions, recents, notebooks, id } = await setup()
    writeFileSync(join(dir, 'Math.inkfold'), 'other')
    expect(await actions.rename(path, 'Math')).toEqual({ ok: false, error: 'exists' })
    expect(await recents.list()).toMatchObject([{ path }])
    expect(notebooks.pathOf(id)).toBe(path)
  })

  it('duplicates to the top of the list with the same thumbnail', async () => {
    const { actions, recents } = await setup()
    await actions.duplicate(path, 'Physics (copy)')
    expect(await recents.list()).toMatchObject([
      { name: 'Physics (copy)', thumbnail, exists: true },
      { name: 'Physics' },
    ])
  })

  it('trashes the file and forgets it', async () => {
    const { actions, recents, notebooks, id, system } = await setup()
    expect(await actions.trash(path)).toEqual({ ok: true, path })
    expect(system.trash).toHaveBeenCalledWith(path)
    expect(await recents.list()).toEqual([])
    expect(notebooks.pathOf(id)).toBeNull()
  })

  it('keeps the file and the entry when the system cannot trash it', async () => {
    const { actions, recents, system } = await setup()
    system.trash.mockRejectedValueOnce(new Error('no trash'))
    expect(await actions.trash(path)).toEqual({ ok: false, error: 'failed', message: 'no trash' })
    expect(existsSync(path)).toBe(true)
    expect(await recents.list()).toHaveLength(1)
  })

  it('does nothing to files that are not in the list', async () => {
    const { actions, system } = await setup()
    const other = join(dir, 'private.txt')
    writeFileSync(other, 'secret')
    for (const result of [
      await actions.trash(other),
      await actions.rename(other, 'x'),
      await actions.duplicate(other, 'y'),
    ]) {
      expect(result).toEqual({ ok: false, error: 'not-found' })
    }
    await actions.reveal(other)
    await actions.copyPath(other)
    expect(existsSync(other)).toBe(true)
    expect(system.trash).not.toHaveBeenCalled()
    expect(system.reveal).not.toHaveBeenCalled()
    expect(system.copy).not.toHaveBeenCalled()
  })
})
