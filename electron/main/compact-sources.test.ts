import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, type PDFRef } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_SCHEMA_VERSION, type Board, type NotebookPage } from '@shared/notebook'
import { compactSources, type CompactionCache } from './compact-sources'
import { decodeNotebook, encodeNotebook, sha256 } from './notebook-archive'

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(import.meta.dirname, '../../tests/fixtures', name)))

const long = fixture('long.pdf')

/** A board whose pages take `sourcePages` from each of the given PDFs, in that order. */
function boardOf(...pdfs: { bytes: Uint8Array; pageCount: number; sourcePages: number[] }[]) {
  const board: Board = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources: pdfs.map((pdf, i) => ({
      id: `s${i}`,
      hash: sha256(pdf.bytes),
      name: `${i}.pdf`,
      pageCount: pdf.pageCount,
    })),
    pages: pdfs.flatMap((pdf, i) =>
      pdf.sourcePages.map((sourcePage, j): NotebookPage => ({
        id: `p${i}-${j}`,
        type: 'pdf',
        source: `s${i}`,
        sourcePage,
        rotation: 0,
      })),
    ),
    objects: [],
    tags: [],
    preferences: {},
  }
  const sources = new Map(pdfs.map((pdf) => [sha256(pdf.bytes), pdf.bytes]))
  return { board, sources }
}

const numbers = (board: Board): number[] =>
  board.pages.flatMap((page) => (page.type === 'pdf' ? [page.sourcePage] : []))

/** Page n is 100 + n points wide, so copies can be told apart. Every page links to page 1..count. */
async function numberedPdf(count: number): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  const pages = Array.from({ length: count }, (_, i) => document.addPage([101 + i, 200]))
  pages[1]?.setRotation(degrees(90))
  pages[1]?.setCropBox(5, 10, 50, 60)
  for (const page of pages) {
    page.drawText('x'.repeat(200))
    const links = pages.map((other) =>
      document.context.register(
        document.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [0, 0, 10, 10],
          Dest: [other.ref, PDFName.of('Fit')],
        }),
      ),
    )
    page.node.set(PDFName.of('Annots'), document.context.obj(links))
  }
  return document.save({ useObjectStreams: false })
}

async function widths(bytes: Uint8Array): Promise<number[]> {
  const document = await PDFDocument.load(bytes)
  return document.getPages().map((page) => page.getSize().width)
}

afterEach(() => vi.restoreAllMocks())

describe('compactSources', () => {
  it('keeps page layers and the layer of a crop while renumbering pages', async () => {
    const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages: [7] })
    board.pages[0]!.layers = [{ id: 'layer-1' }, { id: 'layer-2', hidden: true }]
    board.objects = [
      {
        id: 'c',
        type: 'crop',
        page: 'p0-0',
        layer: 'layer-2',
        source: 's0',
        sourcePage: 9,
        rect: [0, 0, 10, 10],
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      },
    ]
    const compacted = await compactSources(board, sources)
    expect(compacted.board.pages[0]).toMatchObject({
      sourcePage: 1,
      layers: board.pages[0]!.layers,
    })
    expect(compacted.board.objects[0]).toMatchObject({ sourcePage: 2, layer: 'layer-2' })
  })

  it('renumbers the outline and clears the entries whose page was dropped', async () => {
    const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages: [3, 7] })
    board.sources[0]!.outline = [
      { title: 'Seven', page: 7, children: [{ title: 'Eight', page: 8 }] },
    ]

    const contents = await compactSources(board, sources)

    expect(contents.board.sources[0]!.outline).toEqual([
      { title: 'Seven', page: 2, children: [{ title: 'Eight', page: null }] },
    ])
    expect(board.sources[0]!.outline![0]!.page).toBe(7)
    const decoded = decodeNotebook(encodeNotebook(contents))
    expect(decoded.board.sources[0]!.outline).toEqual(contents.board.sources[0]!.outline)
  })

  it('keeps the PDF as it is when every page is used', async () => {
    const pdf = fixture('sample-a.pdf')
    const { board, sources } = boardOf({ bytes: pdf, pageCount: 3, sourcePages: [3, 1, 2] })
    const result = await compactSources(board, sources)
    expect(result.board).toEqual(board)
    expect(result.sources.get(sha256(pdf))).toBe(pdf)
  })

  it('leaves out a source no page uses, without needing its bytes', async () => {
    const { board, sources } = boardOf(
      { bytes: fixture('sample-a.pdf'), pageCount: 3, sourcePages: [] },
      { bytes: fixture('sample-b.pdf'), pageCount: 2, sourcePages: [1, 2] },
    )
    sources.delete(board.sources[0]!.hash)
    const result = await compactSources(board, sources)
    expect(result.board.sources).toEqual([board.sources[1]])
    expect([...result.sources.keys()]).toEqual([board.sources[1]!.hash])
  })

  it('writes 3 of 200 pages as a much smaller PDF, keeping the page ids', async () => {
    const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages: [180, 5, 100] })
    const original = structuredClone(board)
    const result = await compactSources(board, sources)

    const [source] = result.board.sources
    const bytes = result.sources.get(source!.hash)!
    expect(source).toEqual({ id: 's0', hash: sha256(bytes), name: '0.pdf', pageCount: 3 })
    expect(bytes.length).toBeLessThan(long.length / 10)
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3)
    expect(numbers(result.board)).toEqual([3, 1, 2])
    expect(result.board.pages.map((p) => p.id)).toEqual(['p0-0', 'p0-1', 'p0-2'])
    // the board in memory is not touched
    expect(board).toEqual(original)
    expect(sources.get(board.sources[0]!.hash)).toBe(long)
  })

  it('copies the right pages, with rotation and crop box, and not the ones they link to', async () => {
    const pdf = await numberedPdf(30)
    const { board, sources } = boardOf({ bytes: pdf, pageCount: 30, sourcePages: [9, 2, 9] })
    const result = await compactSources(board, sources)

    const bytes = result.sources.get(result.board.sources[0]!.hash)!
    expect(numbers(result.board)).toEqual([2, 1, 2])
    expect(await widths(bytes)).toEqual([102, 109])
    const [turned] = (await PDFDocument.load(bytes)).getPages()
    expect(turned!.getRotation().angle).toBe(90)
    expect(turned!.getCropBox()).toEqual({ x: 5, y: 10, width: 50, height: 60 })
    expect(bytes.length).toBeLessThan(pdf.length / 3)
  })

  it('changes nothing when its own result is compacted again', async () => {
    const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages: [7, 2] })
    const once = await compactSources(board, sources)
    expect(await compactSources(once.board, once.sources)).toEqual(once)
  })

  it('reuses the cached PDF while the set of used pages stays the same', async () => {
    const cache: CompactionCache = new Map()
    const bytesFor = async (sourcePages: number[]) => {
      const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages })
      const result = await compactSources(board, sources, cache)
      return result.sources.get(result.board.sources[0]!.hash)!
    }
    const first = await bytesFor([4, 8])
    expect(await bytesFor([8, 4, 4])).toBe(first)
    expect(await bytesFor([4, 9])).not.toBe(first)
    expect(cache.size).toBe(1)
  })

  it('keeps the whole PDF, without renumbering, when pdf-lib cannot copy it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const bytes of [fixture('locked.pdf'), new Uint8Array([1, 2, 3])]) {
      const { board, sources } = boardOf({ bytes, pageCount: 2, sourcePages: [2] })
      const result = await compactSources(board, sources)
      expect(result.board).toEqual(board)
      expect(result.sources.get(sha256(bytes))).toBe(bytes)
    }
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a list of hidden layers', (layer: PDFRef) => ({ OFF: [layer] })],
    ['a hidden base state', () => ({ BaseState: 'OFF', ON: [] })],
  ])('keeps the whole PDF when it hides layers by %s', async (_, config) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const document = await PDFDocument.load(fixture('sample-a.pdf'))
    const layer = document.context.register(document.context.obj({ Type: 'OCG' }))
    document.catalog.set(
      PDFName.of('OCProperties'),
      document.context.obj({ OCGs: [layer], D: config(layer) }),
    )
    const bytes = await document.save()
    const { board, sources } = boardOf({ bytes, pageCount: 3, sourcePages: [1] })
    expect((await compactSources(board, sources)).board).toEqual(board)
  })

  it('merges sources that compact to the same bytes, so the file can be opened', async () => {
    // Reopened notebook (already compacted), then the same page imported from the book again.
    const imported = boardOf({ bytes: long, pageCount: 200, sourcePages: [5] })
    const first = await compactSources(imported.board, imported.sources)
    const compacted = first.sources.get(first.board.sources[0]!.hash)!
    const { board, sources } = boardOf(
      { bytes: compacted, pageCount: 1, sourcePages: [1] },
      { bytes: long, pageCount: 200, sourcePages: [5] },
    )
    const result = await compactSources(board, sources)
    expect(result.board.sources).toEqual([board.sources[0]])
    expect(result.board.pages.map((p) => p.type === 'pdf' && [p.source, p.sourcePage])).toEqual([
      ['s0', 1],
      ['s0', 1],
    ])
    expect(decodeNotebook(encodeNotebook(result)).board).toEqual(result.board)
  })

  it('refuses a used source with no bytes', async () => {
    const { board } = boardOf({ bytes: long, pageCount: 200, sourcePages: [1] })
    await expect(compactSources(board, new Map())).rejects.toThrow(/Missing bytes/)
  })

  it('encodes into an archive that decodes to the same board', async () => {
    const { board, sources } = boardOf(
      { bytes: long, pageCount: 200, sourcePages: [100, 5] },
      { bytes: fixture('sample-b.pdf'), pageCount: 2, sourcePages: [2] },
    )
    const result = await compactSources(board, sources)
    const decoded = decodeNotebook(encodeNotebook(result))
    expect(decoded.board).toEqual(result.board)
    expect(numbers(decoded.board)).toEqual([2, 1, 1])
    for (const source of decoded.board.sources) {
      const document = await PDFDocument.load(decoded.sources.get(source.hash)!)
      expect(document.getPageCount()).toBe(source.pageCount)
    }
  })
  it('keeps the source page of a crop that no notebook page shows, and renumbers it', async () => {
    const { board, sources } = boardOf({ bytes: long, pageCount: 200, sourcePages: [5, 100] })
    // The crop is cut from page 50, which no page of the notebook uses; it sits on the first page.
    board.objects.push({
      id: 'c1',
      type: 'crop',
      page: 'p0-0',
      source: 's0',
      sourcePage: 50,
      rect: [10, 20, 100, 50],
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    })
    const result = await compactSources(board, sources)
    expect(numbers(result.board)).toEqual([1, 3])
    expect(result.board.objects[0]).toMatchObject({ source: 's0', sourcePage: 2 })
    // The archive opens again and the crop still points into the written PDF.
    const decoded = decodeNotebook(encodeNotebook(result))
    expect(decoded.board).toEqual(result.board)
    expect(decoded.board.sources[0]!.pageCount).toBe(3)
  })

  it('keeps a source that only a crop uses', async () => {
    const { board, sources } = boardOf(
      { bytes: long, pageCount: 200, sourcePages: [1] },
      { bytes: fixture('sample-b.pdf'), pageCount: 2, sourcePages: [] },
    )
    board.objects.push({
      id: 'c1',
      type: 'crop',
      page: 'p0-0',
      source: 's1',
      sourcePage: 2,
      rect: [0, 0, 50, 50],
      x: 0,
      y: 0,
      width: 50,
      height: 50,
    })
    const result = await compactSources(board, sources)
    expect(result.board.sources).toHaveLength(2)
    expect(decodeNotebook(encodeNotebook(result)).board).toEqual(result.board)
  })

  it('keeps the links between the kept pages, naming none of them', async () => {
    // Pages 1, 3 and 5 stay; page 1 links to 3, to the named appendix (5) and to 4.
    const bytes = fixture('links.pdf')
    const { board, sources } = boardOf({ bytes, pageCount: 5, sourcePages: [1, 3, 5] })
    const compacted = await compactSources(board, sources)
    const [written] = [...compacted.sources.values()]
    const document = await PDFDocument.load(written!)
    const pages = document.getPages()
    const annotations = pages[0]!.node.lookup(PDFName.of('Annots'), PDFArray)
    const destination = (i: number): PDFArray => {
      const annotation = annotations.lookup(i, PDFDict)
      const action = annotation.lookupMaybe(PDFName.of('A'), PDFDict)
      return (
        action ? action.lookup(PDFName.of('D')) : annotation.lookup(PDFName.of('Dest'))
      ) as PDFArray
    }
    expect(destination(0).get(0)).toBe(pages[1]!.ref)
    expect(destination(1).get(0)).toBe(pages[2]!.ref)
    // Page 4 is left out: its link leads to no page of the file.
    expect(pages.map((page) => page.ref)).not.toContain(destination(2).get(0))
  })
})
