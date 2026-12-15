import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_SCHEMA_VERSION, type Board } from '@shared/notebook'
import { sha256 } from './notebook-archive'
import { createNotebookService } from './notebook-service'

const pdf = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, '../../tests/fixtures/sample-b.pdf')),
)
const hash = sha256(pdf)

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-service-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function boardWithPdf(): Board {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources: [{ id: 's', hash, name: 'sample-b.pdf', pageCount: 1 }],
    pages: [{ id: 'p', type: 'pdf', source: 's', sourcePage: 1, rotation: 0 }],
    objects: [
      {
        id: 'o',
        type: 'stroke',
        page: 'p',
        tool: 'pen',
        color: '#000000',
        width: 1,
        points: [[1, 2, 0.5]],
      },
    ],
    tags: [],
    preferences: { zoom: 1.5 },
  }
}

describe('notebook service', () => {
  it('saves, closes and reopens a notebook with identical pages, strokes and PDFs', async () => {
    const onUsed = vi.fn()
    const service = createNotebookService({ onUsed })
    const created = service.create()
    expect(created.path).toBeNull()
    expect(service.addSource(created.id, pdf)).toBe(hash)

    const file = join(dir, 'physics.inkfold')
    expect(await service.save(created.id, boardWithPdf(), file)).toEqual({ ok: true, path: file })
    expect(service.pathOf(created.id)).toBe(file)
    service.close(created.id)

    const reopened = await service.open(file)
    if (!reopened.ok) throw new Error(reopened.error)
    expect(reopened.notebook.board).toEqual(boardWithPdf())
    expect(reopened.notebook.sources[hash]).toEqual(pdf)
    expect(reopened.notebook.path).toBe(file)
    expect(onUsed).toHaveBeenCalledTimes(2)
    expect(onUsed).toHaveBeenCalledWith(file)
  })

  it('keeps the sources across saves, so autosave only needs the board', async () => {
    const service = createNotebookService()
    const file = join(dir, 'a.inkfold')
    writeFileSync(file, '')
    const first = service.create()
    service.addSource(first.id, pdf)
    await service.save(first.id, boardWithPdf(), file)

    const opened = await service.open(file)
    if (!opened.ok) throw new Error(opened.error)
    const changed = { ...opened.notebook.board, preferences: { zoom: 2 } }
    expect((await service.save(opened.notebook.id, changed, file)).ok).toBe(true)

    const again = await service.open(file)
    if (!again.ok) throw new Error(again.error)
    expect(again.notebook.board.preferences).toEqual({ zoom: 2 })
    expect(again.notebook.sources[hash]).toEqual(pdf)
  })

  it('imports a PDF once and rejects an unknown notebook', async () => {
    const service = createNotebookService()
    const { id } = service.create()
    expect(service.addSource(id, pdf)).toBe(hash)
    expect(service.addSource(id, pdf.slice())).toBe(hash)
    expect(() => service.addSource('nope', pdf)).toThrow('Unknown notebook')

    const file = join(dir, 'imported.inkfold')
    expect((await service.save(id, boardWithPdf(), file)).ok).toBe(true)
    const reopened = await service.open(file)
    if (!reopened.ok) throw new Error(reopened.error)
    expect(Object.keys(reopened.notebook.sources)).toEqual([hash])
  })

  it('runs saves of one notebook in call order', async () => {
    const order: string[] = []
    const service = createNotebookService({
      writeFile: async (path) => {
        await new Promise((r) => setTimeout(r, path.endsWith('1.inkfold') ? 20 : 0))
        order.push(path)
      },
    })
    const { id, board } = service.create()
    await Promise.all([
      service.save(id, board, join(dir, '1.inkfold')),
      service.save(id, board, join(dir, '2.inkfold')),
    ])
    expect(order).toEqual([join(dir, '1.inkfold'), join(dir, '2.inkfold')])
    expect(service.pathOf(id)).toBe(join(dir, '2.inkfold'))
  })

  it('refuses an invalid board without touching the file', async () => {
    const service = createNotebookService()
    const file = join(dir, 'keep.inkfold')
    writeFileSync(file, 'previous')
    const { id } = service.create()
    const result = await service.save(id, { ...boardWithPdf() }, file) // source bytes unknown
    expect(result.ok).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe('previous')
    expect(service.pathOf(id)).toBeNull()
  })

  it('maps open failures to friendly error codes', async () => {
    const service = createNotebookService()
    expect(await service.open(join(dir, 'missing.inkfold'))).toMatchObject({
      ok: false,
      error: 'not-found',
    })
    const garbage = join(dir, 'garbage.inkfold')
    writeFileSync(garbage, 'definitely not a zip')
    expect(await service.open(garbage)).toEqual({ ok: false, error: 'corrupt', path: garbage })
    expect(await service.open(dir)).toMatchObject({ ok: false })
  })

  it('reports an unknown session instead of throwing', async () => {
    const service = createNotebookService()
    const result = await service.save('nope', boardWithPdf(), join(dir, 'x.inkfold'))
    expect(result.ok).toBe(false)
  })

  it('writes each picture once, only while an image uses it, and reads it back', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    const unused = new Uint8Array([9, 9, 9])
    const service = createNotebookService()
    const { id } = service.create()
    service.addSource(id, pdf)
    const asset = service.addAsset(id, png)
    expect(service.addAsset(id, png.slice())).toBe(asset)
    service.addAsset(id, unused)
    const image = (n: string): Board['objects'][number] => ({
      id: n,
      type: 'image',
      page: 'p',
      asset,
      mime: 'image/png',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    })
    const board = { ...boardWithPdf(), objects: [image('a'), image('b')] }

    const file = join(dir, 'pictures.inkfold')
    expect((await service.save(id, board, file)).ok).toBe(true)
    const entries = Object.keys(unzipSync(new Uint8Array(readFileSync(file))))
    expect(entries.filter((name) => name.startsWith('assets/'))).toEqual([`assets/${asset}`])

    const reopened = await service.open(file)
    if (!reopened.ok) throw new Error(reopened.error)
    expect(reopened.notebook.assets).toEqual({ [asset]: png })

    // Undo can bring a picture back after a save without it.
    expect((await service.save(id, boardWithPdf(), file)).ok).toBe(true)
    expect((await service.save(id, board, file)).ok).toBe(true)
    expect(() => service.addAsset('nope', png)).toThrow('Unknown notebook')
  })
})
