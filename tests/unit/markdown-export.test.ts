import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { extractFormulas, texToVector } from '@/lib/math-svg'
import { newMarkdown } from '@shared/markdown-block'
import { pathOperators } from '@shared/markdown-export'
import { createEmptyBoard, type Board, type MarkdownObject } from '@shared/notebook'
import { exportPdf } from '@shared/pdf-export'

const board = (...objects: MarkdownObject[]): Board => ({
  ...createEmptyBoard(),
  pages: [{ id: 'p', type: 'blank', template: 'plain', size: [400, 300], rotation: 0 }],
  objects,
})

/** The page's content stream as text. */
async function content(bytes: Uint8Array): Promise<{ text: string; images: number }> {
  const doc = await PDFDocument.load(bytes)
  const page = doc.getPages()[0]!
  const contents = page.node.Contents()
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents]
  let text = ''
  for (const ref of refs) {
    const stream = ref instanceof PDFRef ? doc.context.lookup(ref) : ref
    if (stream instanceof PDFRawStream)
      text += new TextDecoder().decode(decodePDFRawStream(stream).decode()) + '\n'
  }
  const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'))
  const images =
    xobjects instanceof PDFDict
      ? xobjects.keys().filter((key) => key.toString().startsWith('/Md')).length
      : 0
  return { text, images }
}

const renderer = {
  formulas: async (block: MarkdownObject) =>
    Promise.all(extractFormulas(block.markdown).map((f) => texToVector(f.tex, f.display))),
  image: async () => null,
}

describe('pathOperators', () => {
  it('turns a quadratic curve into the equal cubic', () => {
    const ops = pathOperators('M0 0Q3 3 6 0Z')
    expect(ops.map((o) => o.toString()).join('\n')).toBe('0 0 m\n2 2 4 2 6 0 c\nh')
  })
})

describe('exporting a formula block', () => {
  it('draws the LaTeX as vector outlines, not as a picture', async () => {
    const block = newMarkdown(
      'm',
      'p',
      'formula',
      { x: 40, y: 40, width: 200, height: 60 },
      '$$\\int_0^1 \\frac{x^2}{\\sqrt{1+x}}\\,dx$$',
    )
    const bytes = await exportPdf({
      board: board(block),
      sources: {},
      options: { pages: null, annotations: false },
      markdown: renderer,
    })
    const { text, images } = await content(bytes)
    expect(images).toBe(0)
    // Many filled curves: each glyph is an outline.
    expect((text.match(/ c\n/g) ?? []).length).toBeGreaterThan(40)
    expect((text.match(/^f$/gm) ?? []).length).toBeGreaterThan(8)
  }, 30000)

  it('scales with the font size and stays vector', async () => {
    const small = newMarkdown('a', 'p', 'formula', { x: 0, y: 0, width: 10, height: 10 }, '$$x^2$$')
    const big = { ...small, id: 'b', fontSize: small.fontSize * 4 }
    const run = async (b: MarkdownObject) =>
      (
        await content(
          await exportPdf({
            board: board(b),
            sources: {},
            options: { pages: null, annotations: false },
            markdown: renderer,
          }),
        )
      ).text
    const [a, b] = [await run(small), await run(big)]
    const scale = (t: string) =>
      Number([...t.matchAll(/^([\d.]+) 0 0 \1 [\d.]+ [\d.]+ cm$/gm)].at(-1)?.[1])
    expect(scale(b) / scale(a)).toBeCloseTo(4, 3)
  }, 30000)

  it('embeds the picture of a plain block', async () => {
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      ),
      (c) => c.charCodeAt(0),
    )
    const block = newMarkdown('m', 'p', 'block', { x: 20, y: 20, width: 100, height: 50 }, '# Hi')
    const bytes = await exportPdf({
      board: board(block),
      sources: {},
      options: { pages: null, annotations: false },
      markdown: { formulas: async () => [], image: async () => png },
    })
    expect((await content(bytes)).images).toBe(1)
  })

  it('leaves blocks out when no renderer is given', async () => {
    const block = newMarkdown('m', 'p', 'block', { x: 20, y: 20, width: 100, height: 50 }, '# Hi')
    const bytes = await exportPdf({
      board: board(block),
      sources: {},
      options: { pages: null, annotations: true },
    })
    expect((await content(bytes)).images).toBe(0)
  })
})
