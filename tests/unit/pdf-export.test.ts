// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFPageLeaf,
  PDFRawStream,
  PDFString,
} from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import {
  createEmptyBoard,
  type Board,
  type NotebookPage,
  type ShapeObject,
  type StrokeObject,
  type TextObject,
} from '@shared/notebook'
import {
  exportPdf,
  inkMatrix,
  picturedSources,
  visibleBox,
  type ExportOptions,
  type ExportProgress,
} from '@shared/pdf-export'

const HASH = 'a'.repeat(64)
const ALL: ExportOptions = { pages: null, annotations: true }

/** A PDF whose page `n` (from 1) is `100 * n` points wide, so order shows in the sizes. */
async function sizedPdf(count: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let n = 1; n <= count; n += 1) {
    doc.addPage([100 * n, 500]).drawRectangle({ x: 10, y: 10, width: 20, height: 20 })
  }
  return doc.save()
}

const pdfPage = (id: string, sourcePage: number, rotation: 0 | 90 = 0): NotebookPage => ({
  id,
  type: 'pdf',
  source: 's',
  sourcePage,
  rotation,
})

const blank = (id: string, size: [number, number] = [300, 200]): NotebookPage => ({
  id,
  type: 'blank',
  template: 'grid',
  size,
  rotation: 0,
})

const stroke = (id: string, page: string, extra: Partial<StrokeObject> = {}): StrokeObject => ({
  id,
  type: 'stroke',
  page,
  tool: 'pen',
  color: '#ff0000',
  width: 4,
  points: [
    [10, 10, 0.5],
    [40, 30, 0.5],
    [80, 20, 0.5],
  ],
  ...extra,
})

function board(pages: NotebookPage[], objects: Board['objects'] = []): Board {
  return {
    ...createEmptyBoard(),
    sources: [{ id: 's', hash: HASH, name: 'exam.pdf', pageCount: 3 }],
    pages,
    objects,
  }
}

/** The page's content streams, decoded. */
function contentOf(doc: PDFDocument, index: number): string {
  const contents = doc.getPage(index).node.Contents()
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents]
  return streams
    .map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1'))
    .join('\n')
}

/** Red fill, as written for `#ff0000`. */
const RED = '1 0 0 rg'

const widths = (doc: PDFDocument): number[] => doc.getPages().map((p) => p.getWidth())

async function run(
  input: Board,
  sources: Record<string, Uint8Array>,
  options = ALL,
): Promise<PDFDocument> {
  return PDFDocument.load(await exportPdf({ board: input, sources, options }))
}

describe('inkMatrix', () => {
  it.each([0, 90, 180, 270])(
    'puts ink where pdf.js shows it on a page rotated by %i with a crop box',
    async (rotate) => {
      const doc = await PDFDocument.create()
      const page = doc.addPage([700, 900])
      page.setCropBox(50, 30, 400, 600)
      page.setRotation(degrees(rotate))
      const loading = getDocument({ data: await doc.save() })
      const viewport = (await (await loading.promise).getPage(1)).getViewport({ scale: 1 })
      const box = visibleBox(page.getMediaBox(), page.getCropBox())
      const [a, b, c, d, e, f] = inkMatrix(box, rotate)

      for (const [u, v] of [
        [0, 0],
        [100, 40],
        [viewport.width, viewport.height],
      ] as const) {
        const [x, y] = viewport.convertToViewportPoint(a * u + c * v + e, b * u + d * v + f)
        expect(x).toBeCloseTo(u, 6)
        expect(y).toBeCloseTo(v, 6)
      }
      await loading.destroy()
    },
  )

  it('falls back to the media box when the crop box is outside it', () => {
    const media = { x: 0, y: 0, width: 10, height: 10 }
    expect(visibleBox(media, { x: 50, y: 50, width: 5, height: 5 })).toEqual({
      x0: 0,
      y0: 0,
      x1: 10,
      y1: 10,
    })
  })
})

const shapeObject = (id: string, page: string, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  type: 'shape',
  page,
  shape: 'rect',
  color: '#00ff00',
  width: 3,
  points: [
    [20, 20],
    [120, 80],
  ],
  ...extra,
})

const textObject = (id: string, page: string, extra: Partial<TextObject> = {}): TextObject => ({
  id,
  type: 'text',
  page,
  x: 20,
  y: 30,
  width: 200,
  text: 'Answer 42',
  font: 'sans',
  size: 14,
  color: '#0000ff',
  ...extra,
})

describe('exportPdf page layers', () => {
  it('leaves hidden layers out unless asked to include them', async () => {
    const page: NotebookPage = {
      ...blank('b'),
      layers: [{ id: 'layer-1' }, { id: 'layer-2', hidden: true }],
    }
    const input = board([page], [stroke('1', 'b', { layer: 'layer-2' })])
    expect(contentOf(await run(input, {}), 0)).not.toContain(RED)
    const all = await run(input, {}, { ...ALL, hiddenLayers: true })
    expect(contentOf(all, 0)).toContain(RED)
  })
})

describe('exportPdf shapes and text', () => {
  it('strokes shapes as vectors with round caps and their color and width', async () => {
    const sources = { [HASH]: await sizedPdf(1) }
    const doc = await run(
      board(
        [pdfPage('p', 1), blank('b')],
        [shapeObject('1', 'p'), shapeObject('2', 'b', { shape: 'ellipse', color: '#ff0000' })],
      ),
      sources,
    )
    const rect = contentOf(doc, 0)
    expect(rect).toContain('0 1 0 RG')
    expect(rect).toContain('3 w')
    expect(rect).toContain('1 J')
    expect(rect).toMatch(/\bS\n/)
    const ellipse = contentOf(doc, 1)
    expect(ellipse).toContain('1 0 0 RG')
    expect(ellipse.match(/ c\n/g)).toHaveLength(4)
  })

  it('writes text as real text in a standard font, wrapped like the screen', async () => {
    const sources = { [HASH]: await sizedPdf(1) }
    const bytes = await exportPdf({
      board: board(
        [pdfPage('p', 1)],
        [textObject('t', 'p', { text: 'Answer 42\nsecond line', width: 400 })],
      ),
      sources,
      options: ALL,
    })
    const loading = getDocument({ data: bytes.slice() })
    const page = await (await loading.promise).getPage(1)
    const content = await page.getTextContent()
    const shown = content.items.map((item) => ('str' in item ? item.str : '')).join('|')
    expect(shown).toContain('Answer 42')
    expect(shown).toContain('second line')
    await loading.destroy()
    expect(contentOf(await PDFDocument.load(bytes), 0)).toContain('0 0 1 rg')
  })

  it('puts the text where the screen has it, on a rotated page too', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([300, 200]).setRotation(degrees(90))
    const bytes = await exportPdf({
      board: {
        ...createEmptyBoard(),
        sources: [{ id: 's', hash: HASH, name: 'x.pdf', pageCount: 1 }],
        pages: [pdfPage('p', 1)],
        objects: [textObject('t', 'p', { x: 10, y: 10, width: 100, text: 'Hi' })],
      },
      sources: { [HASH]: await doc.save() },
      options: ALL,
    })
    const loading = getDocument({ data: bytes.slice() })
    const page = await (await loading.promise).getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    const [item] = (await page.getTextContent()).items
    const [x, y] = viewport.convertToViewportPoint(
      (item as { transform: number[] }).transform[4]!,
      (item as { transform: number[] }).transform[5]!,
    )
    // The ink coordinates are in the page as pdf.js shows it: the baseline is a little below y = 10.
    expect(x).toBeCloseTo(10, 0)
    expect(y).toBeGreaterThan(10)
    expect(y).toBeLessThan(10 + 14 * 1.25)
    await loading.destroy()
  })

  it('leaves shapes and text out without annotations', async () => {
    const sources = { [HASH]: await sizedPdf(1) }
    const input = board([pdfPage('p', 1)], [shapeObject('1', 'p'), textObject('2', 'p')])
    const clean = await run(input, sources, { pages: null, annotations: false })
    expect(contentOf(clean, 0)).not.toContain('0 1 0 RG')
    expect(contentOf(clean, 0)).not.toContain('Tj')
  })

  it('writes letters the standard fonts lack as a question mark instead of failing', async () => {
    const sources = { [HASH]: await sizedPdf(1) }
    const doc = await run(
      board([pdfPage('p', 1)], [textObject('t', 'p', { text: 'ok 漢' })]),
      sources,
    )
    expect(doc.getPageCount()).toBe(1)
  })
})

describe('exportPdf', () => {
  it('writes every page in notebook order, blank pages included', async () => {
    const doc = await run(
      board([pdfPage('p1', 3), blank('b', [250, 120]), pdfPage('p2', 1), pdfPage('p3', 2)]),
      { [HASH]: await sizedPdf(3) },
    )
    expect(widths(doc)).toEqual([300, 250, 100, 200])
    expect(doc.getPage(1).getHeight()).toBe(120)
  })

  it('writes only the chosen pages', async () => {
    const doc = await run(
      board([pdfPage('p1', 1), pdfPage('p2', 2), blank('b'), pdfPage('p3', 3)]),
      { [HASH]: await sizedPdf(3) },
      { pages: [2, 3], annotations: true },
    )
    expect(widths(doc)).toEqual([200, 300])
  })

  it('draws ink as vector paths, and leaves it out on request', async () => {
    const sources = { [HASH]: await sizedPdf(1) }
    const input = board(
      [pdfPage('p', 1), blank('b')],
      [stroke('1', 'p'), stroke('2', 'b', { color: '#ff0000' })],
    )
    const inked = await run(input, sources)
    for (const index of [0, 1]) {
      expect(contentOf(inked, index)).toContain(RED)
      // Bezier curves, not an image.
      expect(contentOf(inked, index)).toMatch(/ c\n/)
    }
    const clean = await run(input, sources, { pages: null, annotations: false })
    expect(contentOf(clean, 0)).not.toContain(RED)
    expect(contentOf(clean, 1)).not.toContain(RED)
    expect(widths(clean)).toEqual([100, 300])
  })

  it('draws highlighters first, translucent and blended', async () => {
    const doc = await run(
      board(
        [pdfPage('p', 1)],
        [
          stroke('pen', 'p'),
          stroke('marker', 'p', { tool: 'highlighter', color: '#00ff008c', width: 14 }),
        ],
      ),
      { [HASH]: await sizedPdf(1) },
    )
    const content = contentOf(doc, 0)
    expect(content.indexOf('0 1 0 rg')).toBeGreaterThan(-1)
    expect(content.indexOf('0 1 0 rg')).toBeLessThan(content.indexOf(RED))
    const resources = String(doc.getPage(0).node.Resources()!.toString())
    expect(resources).toContain('/ExtGState')
    const states = doc.context
      .enumerateIndirectObjects()
      .map(([, object]) => object.toString())
      .concat(resources)
      .join('\n')
    expect(states).toContain('/BM /Multiply')
  })

  it('keeps ink on one copy of a duplicated page off the other', async () => {
    const doc = await run(board([pdfPage('first', 1), pdfPage('copy', 1)], [stroke('1', 'copy')]), {
      [HASH]: await sizedPdf(1),
    })
    expect(contentOf(doc, 0)).not.toContain(RED)
    expect(contentOf(doc, 1)).toContain(RED)
  })

  it('adds the rotation given by the user to the page', async () => {
    const source = await PDFDocument.create()
    source.addPage([100, 200]).setRotation(degrees(90))
    const doc = await run(board([pdfPage('p', 1, 90), { ...blank('b'), rotation: 270 }]), {
      [HASH]: await source.save(),
    })
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([180, 270])
  })

  it('exports a sideways scan with a crop box', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../fixtures/rotated.pdf')),
    )
    const doc = await run(board([pdfPage('p', 1)], [stroke('1', 'p')]), { [HASH]: bytes })
    // [0 k k 0 x0 y0], the matrix of a page rotated by 90.
    expect(contentOf(doc, 0)).toContain('0 1 1 0 50 30 cm')
    expect(doc.getPage(0).getRotation().angle).toBe(90)
  })

  it('reports progress page by page, then saving', async () => {
    const seen: ExportProgress[] = []
    await exportPdf({
      board: board([blank('a'), blank('b')]),
      sources: {},
      options: ALL,
      onProgress: (p) => seen.push(p),
    })
    expect(seen).toEqual([
      { stage: 'pages', done: 0, total: 2 },
      { stage: 'pages', done: 1, total: 2 },
      { stage: 'pages', done: 2, total: 2 },
      { stage: 'saving', total: 2 },
    ])
  })

  it('stops when aborted', async () => {
    const controller = new AbortController()
    const done: number[] = []
    const result = exportPdf({
      board: board([blank('a'), blank('b'), blank('c')]),
      sources: {},
      options: ALL,
      signal: controller.signal,
      onProgress: (p) => {
        if (p.stage !== 'pages') return
        done.push(p.done)
        if (p.done === 1) controller.abort()
      },
    })
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(done).toEqual([0, 1])
  })

  it('names the source that is encrypted or unreadable', async () => {
    const locked = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../fixtures/locked.pdf')),
    )
    const input = board([pdfPage('p', 1)])
    await expect(run(input, { [HASH]: locked })).rejects.toMatchObject({
      code: 'protected',
      source: 'exam.pdf',
    })
    await expect(run(input, {})).rejects.toMatchObject({ code: 'source' })
    await expect(run(input, { [HASH]: new Uint8Array([1, 2, 3]) })).rejects.toMatchObject({
      code: 'source',
    })
  })

  it('writes ink coordinates to 0.01 pt', async () => {
    const points: StrokeObject['points'] = [
      [10.11, 10.37, 0.33],
      [40.53, 30.79, 0.71],
      [80.97, 20.13, 0.52],
    ]
    const doc = await run(board([blank('b')], [stroke('1', 'b', { points })]), {})
    const content = contentOf(doc, 0)
    expect(content).toMatch(/ c\n/)
    const path = content.split('\n').filter((line) => / [mc]$/.test(line))
    expect(path.join('\n')).not.toMatch(/\.\d{3}/)
  })

  it('stores the pattern of equal blank pages once', async () => {
    const lined = { ...blank('c'), template: 'lined' } as NotebookPage
    const doc = await run(board([blank('a'), blank('b'), lined]), {})
    const forms = doc.getPages().map((page) => {
      const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
      return String(xobjects.values()[0])
    })
    expect(forms[1]).toBe(forms[0])
    expect(forms[2]).not.toBe(forms[0])
  })

  it('leaves out the pages that links of an exported page point to', async () => {
    const source = await PDFDocument.create()
    const [first, second, third] = [1, 2, 3].map((n) => source.addPage([100 * n, 500]))
    third!.drawText('secret chapter')
    const links = [second!, third!].map((target) =>
      source.context.register(
        source.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [0, 0, 10, 10],
          Dest: [target.ref, 'Fit'],
        }),
      ),
    )
    first!.node.set(PDFName.of('Annots'), source.context.obj(links))

    const doc = await run(board([pdfPage('p1', 1), pdfPage('p2', 2)]), {
      [HASH]: await source.save(),
    })
    expect(widths(doc)).toEqual([100, 200])
    expect(doc.getPage(0).node.Annots()!.size()).toBe(2)
    const leftOut = doc.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object.toString().includes('0 0 300 500'))
    expect(leftOut).toEqual([])
  })

  /**
   * Three pages; the first has a link to the second in each way a PDF can write one, plus one to
   * the third.
   */
  async function linkedPdf(): Promise<Uint8Array> {
    const source = await PDFDocument.create()
    const [first, second, third] = [1, 2, 3].map((n) => source.addPage([100 * n, 500]))
    const { context } = source
    const fit = (page: typeof first) => context.obj([page!.ref, 'Fit'])
    source.catalog.set(PDFName.of('Dests'), context.obj({ old: { D: fit(second) } }))
    const leaf = context.register(context.obj({ Names: [PDFString.of('chapter'), fit(second)] }))
    source.catalog.set(PDFName.of('Names'), context.obj({ Dests: { Kids: [leaf] } }))
    const action = context.register(context.obj({ S: 'GoTo', D: fit(second) }))
    const links = [
      { Dest: fit(second) },
      { A: action },
      { A: action },
      { Dest: PDFName.of('old') },
      { A: { S: 'GoTo', D: PDFString.of('chapter') } },
      { Dest: fit(third) },
    ].map((link) =>
      context.register(
        context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], ...link }),
      ),
    )
    first!.node.set(PDFName.of('Annots'), context.obj(links))
    return source.save()
  }

  /** Where pdf.js says the links of a page lead: a page index, or `null` for nowhere. */
  async function linkTargets(bytes: Uint8Array, page: number): Promise<(number | null)[]> {
    const loading = getDocument({ data: bytes.slice() })
    const pdf = await loading.promise
    const annotations = await (await pdf.getPage(page)).getAnnotations()
    const targets = await Promise.all(
      annotations.map(async ({ dest }) => {
        const ref = Array.isArray(dest) ? dest[0] : null
        return ref ? await pdf.getPageIndex(ref).catch(() => null) : null
      }),
    )
    await loading.destroy()
    return targets
  }

  it('keeps links between exported pages, however they are written', async () => {
    const sources = { [HASH]: await linkedPdf() }
    // The target comes before the linking page, and twice: links lead to its first copy.
    const bytes = await exportPdf({
      board: board([blank('b'), pdfPage('two', 2), pdfPage('one', 1), pdfPage('again', 2)]),
      sources,
      options: ALL,
    })
    expect(await linkTargets(bytes, 3)).toEqual([1, 1, 1, 1, 1, null])
    // No loose copy of the target page is left in the file.
    const doc = await PDFDocument.load(bytes)
    const pages = doc.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFPageLeaf)
    expect(pages).toHaveLength(4)
  })

  it('leaves a link to a page that was not exported dead', async () => {
    const bytes = await exportPdf({
      board: board([pdfPage('one', 1)]),
      sources: { [HASH]: await linkedPdf() },
      options: ALL,
    })
    expect(await linkTargets(bytes, 1)).toEqual([null, null, null, null, null, null])
  })

  it('leaves out the images that no exported page uses from shared resources', async () => {
    const source = await PDFDocument.create()
    const { context } = source
    const images = [1, 2, 3].map(() =>
      context.register(
        context.stream(new Uint8Array(10_000), {
          Type: 'XObject',
          Subtype: 'Image',
          Width: 100,
          Height: 100,
          ColorSpace: 'DeviceGray',
          BitsPerComponent: 8,
        }),
      ),
    )
    const shared = context.register(
      context.obj({ XObject: { Im0: images[0]!, Im1: images[1]!, Im2: images[2]! } }),
    )
    images.forEach((_, n) => {
      const page = source.addPage([100, 100])
      page.node.set(PDFName.of('Resources'), shared)
      page.node.set(
        PDFName.of('Contents'),
        context.register(context.stream(`q 90 0 0 90 0 0 cm /Im${n} Do Q`)),
      )
    })
    const bytes = await exportPdf({
      board: board([pdfPage('p', 2)], [stroke('1', 'p')]),
      sources: { [HASH]: await source.save() },
      options: ALL,
    })
    expect(bytes.length).toBeGreaterThan(10_000)
    expect(bytes.length).toBeLessThan(20_000)
  })

  it('refuses to write an empty PDF', async () => {
    await expect(run(board([]), {})).rejects.toMatchObject({ code: 'empty' })
  })
})

describe('sources that cannot be copied', () => {
  const LOCKED = 'b'.repeat(64)
  const JPEG = Uint8Array.from(
    Buffer.from(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
      'base64',
    ),
  )
  const locked = new Uint8Array(
    readFileSync(resolve(import.meta.dirname, '../fixtures/locked.pdf')),
  )

  const lockedPage = (id: string, sourcePage = 1): NotebookPage => ({
    id,
    type: 'pdf',
    source: 'l',
    sourcePage,
    rotation: 0,
  })

  function mixed(pages: NotebookPage[], objects: Board['objects'] = []): Board {
    return {
      ...board(pages, objects),
      sources: [
        { id: 's', hash: HASH, name: 'book.pdf', pageCount: 3 },
        { id: 'l', hash: LOCKED, name: 'exam.pdf', pageCount: 1 },
      ],
    }
  }

  function rasterizer() {
    const calls: string[] = []
    let disposed = false
    return {
      calls,
      get disposed() {
        return disposed
      },
      page: async (_s: unknown, n: number) => {
        calls.push(`page ${n}`)
        return { jpeg: JPEG, width: 612, height: 792 }
      },
      region: async (_s: unknown, n: number) => {
        calls.push(`region ${n}`)
        return { jpeg: JPEG, width: 50, height: 40 }
      },
      dispose: () => {
        disposed = true
      },
    }
  }

  it('exports a locked source as a picture, with vector ink, in page order', async () => {
    const raster = rasterizer()
    const input = mixed(
      [pdfPage('a', 2), lockedPage('b'), blank('c'), pdfPage('d', 1)],
      [stroke('1', 'b'), stroke('2', 'a')],
    )
    const bytes = await exportPdf({
      board: input,
      sources: { [HASH]: await sizedPdf(3), [LOCKED]: locked },
      options: ALL,
      rasterizer: raster,
    })
    const doc = await PDFDocument.load(bytes)
    expect(widths(doc)).toEqual([200, 612, 300, 100])
    expect(raster.calls).toEqual(['page 1'])
    expect(raster.disposed).toBe(true)
    // The picture is an image XObject; the stroke is a filled path, not a bitmap.
    const xobjects = doc.getPage(1).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
    expect(xobjects.values()).toHaveLength(1)
    expect(contentOf(doc, 1)).toContain(RED)
    expect(contentOf(doc, 0)).toContain(RED)
  })

  it('keeps the page rotation and shares one picture between copies of a page', async () => {
    const raster = rasterizer()
    const input = mixed([lockedPage('a'), { ...lockedPage('b'), rotation: 90 }])
    const doc = await PDFDocument.load(
      await exportPdf({
        board: input,
        sources: { [LOCKED]: locked },
        options: ALL,
        rasterizer: raster,
      }),
    )
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 90])
  })

  it('draws a crop of a locked source as a picture', async () => {
    const raster = rasterizer()
    const crop = {
      id: 'c1',
      type: 'crop' as const,
      page: 'x',
      source: 'l',
      sourcePage: 1,
      rect: [10, 10, 50, 40] as [number, number, number, number],
      x: 20,
      y: 20,
      width: 100,
      height: 80,
    }
    const doc = await PDFDocument.load(
      await exportPdf({
        board: mixed([blank('x')], [crop]),
        sources: { [LOCKED]: locked },
        options: { pages: null, annotations: false },
        rasterizer: raster,
      }),
    )
    expect(raster.calls).toEqual(['region 1'])
    expect(
      doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).keys(),
    ).toHaveLength(2)
  })

  it('still fails when a source is missing, and without a rasterizer', async () => {
    const input = mixed([lockedPage('a')])
    await expect(
      exportPdf({ board: input, sources: {}, options: ALL, rasterizer: rasterizer() }),
    ).rejects.toMatchObject({ code: 'source' })
    await expect(
      exportPdf({ board: input, sources: { [LOCKED]: locked }, options: ALL }),
    ).rejects.toMatchObject({ code: 'protected' })
  })

  it('names the sources that would go out as pictures', async () => {
    const input = mixed([pdfPage('a', 1), lockedPage('b')])
    const sources = { [HASH]: await sizedPdf(3), [LOCKED]: locked }
    expect(await picturedSources(input, sources, input.pages)).toEqual(['exam.pdf'])
    expect(await picturedSources(input, sources, [input.pages[0]!])).toEqual([])
  })
})
