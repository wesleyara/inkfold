import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRecentsStore, MAX_RECENTS, sanitizeRecents } from './recents'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-recents-'))
  file = join(dir, 'recents.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** A clock that ticks one minute per call. */
function clock(): () => Date {
  let t = Date.UTC(2026, 0, 1)
  return () => new Date((t += 60_000))
}

describe('recents store', () => {
  it('lists touched notebooks newest first and flags missing files', async () => {
    const a = join(dir, 'a.inkfold')
    writeFileSync(a, '')
    const store = createRecentsStore(file, clock())
    await store.touch(a)
    await store.touch(join(dir, 'gone.inkfold'))
    const list = await store.list()
    expect(list.map((e) => [e.name, e.exists])).toEqual([
      ['gone', false],
      ['a', true],
    ])
  })

  it('moves a touched notebook back to the top and keeps its thumbnail', async () => {
    const store = createRecentsStore(file, clock())
    await store.touch('/x/a.inkfold')
    await store.setThumbnail('/x/a.inkfold', PNG)
    await store.touch('/x/b.inkfold')
    await store.touch('/x/a.inkfold')
    const list = await store.list()
    expect(list.map((e) => e.name)).toEqual(['a', 'b'])
    expect(list[0]?.thumbnail).toBe(PNG)
  })

  it('removes entries and persists across store instances', async () => {
    const store = createRecentsStore(file, clock())
    await store.touch('/x/a.inkfold')
    await store.touch('/x/b.inkfold')
    await store.remove('/x/a.inkfold')
    const reloaded = createRecentsStore(file)
    expect((await reloaded.list()).map((e) => e.path)).toEqual(['/x/b.inkfold'])
  })

  it(`keeps at most ${MAX_RECENTS} entries`, async () => {
    const store = createRecentsStore(file, clock())
    for (let i = 0; i < MAX_RECENTS + 3; i += 1) await store.touch(`/x/${i}.inkfold`)
    const list = await store.list()
    expect(list).toHaveLength(MAX_RECENTS)
    expect(list[0]?.name).toBe(String(MAX_RECENTS + 2))
  })

  it('rejects thumbnails that are not small image data URLs', async () => {
    const store = createRecentsStore(file, clock())
    await store.touch('/x/a.inkfold')
    await store.setThumbnail('/x/a.inkfold', 'https://example.com/x.png')
    await store.setThumbnail('/x/a.inkfold', `data:image/png;base64,${'A'.repeat(300_000)}`)
    expect((await store.list())[0]?.thumbnail).toBeNull()
  })

  it('starts empty when the file is missing or corrupt', async () => {
    expect(await createRecentsStore(file).list()).toEqual([])
    writeFileSync(file, '{oops')
    expect(await createRecentsStore(file).list()).toEqual([])
  })

  it('serializes concurrent updates', async () => {
    const store = createRecentsStore(file, clock())
    await Promise.all([store.touch('/x/a.inkfold'), store.touch('/x/b.inkfold')])
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { entries: unknown[] }
    expect(saved.entries).toHaveLength(2)
  })
})

describe('sanitizeRecents', () => {
  it('drops malformed and duplicated entries', () => {
    expect(
      sanitizeRecents({
        entries: [
          { path: '/a.inkfold', lastOpenedAt: '2026-01-02T00:00:00.000Z', thumbnail: 5 },
          { path: '/a.inkfold', lastOpenedAt: '2026-01-01T00:00:00.000Z' },
          { path: '', lastOpenedAt: '2026-01-01T00:00:00.000Z' },
          { path: '/b.inkfold', lastOpenedAt: 'not a date' },
          'junk',
        ],
      }),
    ).toEqual([
      { path: '/a.inkfold', name: 'a', lastOpenedAt: '2026-01-02T00:00:00.000Z', thumbnail: null },
    ])
    expect(sanitizeRecents(null)).toEqual([])
  })
})
