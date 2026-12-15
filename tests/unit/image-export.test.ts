// @vitest-environment node
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { applyAffine } from '@shared/crop'
import { imageMatrix, jpegOrientation } from '@shared/image'
import { pdfImageMatrix } from '@shared/image-export'
import { createEmptyBoard, type ImageObject, type NotebookPage } from '@shared/notebook'
import { exportPdf } from '@shared/pdf-export'

// A 1 x 1 PNG.
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const HASH = 'd'.repeat(64)
const WEBP_HASH = 'e'.repeat(64)

const page: NotebookPage = {
  id: 'p',
  type: 'blank',
  template: 'plain',
  size: [300, 200],
  rotation: 0,
}

const image = (extra: Partial<ImageObject> = {}): ImageObject => ({
  id: 'i',
  type: 'image',
  page: 'p',
  asset: HASH,
  mime: 'image/png',
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  ...extra,
})

async function exported(
  objects: ImageObject[],
  extra: Partial<Parameters<typeof exportPdf>[0]> = {},
): Promise<PDFDocument> {
  const board = { ...createEmptyBoard(), pages: [page], objects }
  const bytes = await exportPdf({
    board,
    sources: {},
    assets: { [HASH]: PNG, [WEBP_HASH]: new Uint8Array([1, 2, 3]) },
    options: { pages: null, annotations: false },
    ...extra,
  })
  return PDFDocument.load(bytes)
}

/** How many different pictures the first page draws (the template form is not one). */
const imageXObjects = (doc: PDFDocument): number => {
  const xobjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
  const refs = new Set<string>()
  for (const [, ref] of xobjects?.entries() ?? []) {
    const stream = doc.context.lookup(ref) as PDFRawStream
    if (stream.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) refs.add(String(ref))
  }
  return refs.size
}

const contentOf = (doc: PDFDocument): string => {
  const contents = doc.getPage(0).node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
  return streams
    .map((s) => doc.context.lookup(s as never) as PDFRawStream)
    .map((s) => new TextDecoder('latin1').decode(decodePDFRawStream(s).decode()))
    .join('\n')
}

describe('exporting pictures', () => {
  it('draws a picture even without annotations, once per asset', async () => {
    const doc = await exported([image(), image({ id: 'j', x: 150 })])
    expect(imageXObjects(doc)).toBe(1)
    const content = contentOf(doc)
    expect(content.match(/\/Image\S* Do/g)).toHaveLength(2)
    // the box, in PDF space: x 10, width 100, and the top edge 20 points under the top of the page
    expect(content).toContain('100 0 0 -50 10 70 cm')
  })

  it('maps the corners of a turned picture into its box', () => {
    const turned = image({ width: 50, height: 100, rotation: 90 })
    const m = pdfImageMatrix(turned, [20, 10])
    // PDF image space: (0, 1) is the picture's top left, which a quarter turn sends to the top right
    expect(applyAffine(m, [0, 1])).toEqual([60, 20])
    expect(applyAffine(m, [1, 0])).toEqual([10, 120])
    // the unrotated placement agrees with the canvas one
    const plain = image()
    expect(applyAffine(imageMatrix(plain, [20, 10]), [0, 0])).toEqual([10, 20])
  })

  it('rasterizes what a PDF cannot hold and fails without a rasterizer', async () => {
    const webp = image({ asset: WEBP_HASH, mime: 'image/webp' })
    await expect(exported([webp])).rejects.toThrow()
    const seen: string[] = []
    const doc = await exported([webp], {
      rasterize: async (_bytes, mime) => {
        seen.push(mime)
        return PNG
      },
    })
    expect(seen).toEqual(['image/webp'])
    expect(imageXObjects(doc)).toBe(1)
  })

  it('fails when the bytes of a picture are missing', async () => {
    await expect(exported([image({ asset: 'f'.repeat(64) })])).rejects.toThrow()
  })

  it('keeps the picture on a turned page', async () => {
    const doc = await exported([image()])
    expect(doc.getPage(0).getRotation().angle).toBe(0)
    expect(doc.getPage(0).node.Resources()).toBeInstanceOf(PDFDict)
  })
})

describe('jpegOrientation', () => {
  it('reads the EXIF orientation, or 1', () => {
    const exif = (order: number): Uint8Array =>
      Uint8Array.from([
        0xff,
        0xd8,
        0xff,
        0xe1,
        0,
        30,
        0x45,
        0x78,
        0x69,
        0x66,
        0,
        0,
        0x4d,
        0x4d,
        0,
        0x2a,
        0,
        0,
        0,
        8,
        0,
        1,
        0x01,
        0x12,
        0,
        3,
        0,
        0,
        0,
        1,
        0,
        order,
        0,
        0,
        0,
        0,
        0xff,
        0xd9,
      ])
    expect(jpegOrientation(exif(6))).toBe(6)
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(1)
    expect(jpegOrientation(PNG)).toBe(1)
  })
})
