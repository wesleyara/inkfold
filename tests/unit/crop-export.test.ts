// @vitest-environment node
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  type PDFRef,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { applyAffine, cropEmbedBox, cropMatrix } from '@shared/crop'
import { createEmptyBoard, type CropObject, type NotebookPage } from '@shared/notebook'
import { exportPdf, inkMatrix, visibleBox } from '@shared/pdf-export'

const HASH = 'b'.repeat(64)

/** A 200 x 300 page, optionally turned and with a crop box that does not start at the origin. */
async function sourcePdf(rotate: 0 | 90, cropBox = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 300])
  page.drawRectangle({ x: 20, y: 40, width: 30, height: 30 })
  page.setRotation(degrees(rotate))
  if (cropBox) page.setCropBox(10, 20, 150, 250)
  return doc.save()
}

const crop = (extra: Partial<CropObject> = {}): CropObject => ({
  id: 'c',
  type: 'crop',
  page: 'target',
  source: 's',
  sourcePage: 1,
  rect: [20, 30, 100, 60],
  x: 50,
  y: 70,
  width: 200,
  height: 120,
  ...extra,
})

const targetPage = (rotation: 0 | 90 = 0): NotebookPage => ({
  id: 'target',
  type: 'blank',
  template: 'plain',
  size: [400, 300],
  rotation,
})

const sourceInk = (rotate: number, cropBox = false) => {
  const media = { x: 0, y: 0, width: 200, height: 300 }
  const visible = cropBox ? { x: 10, y: 20, width: 140, height: 230 } : media
  return inkMatrix(visibleBox(media, visible), rotate)
}

describe('cropMatrix', () => {
  for (const [rotate, cropBox] of [
    [0, false],
    [90, false],
    [0, true],
    [90, true],
  ] as const) {
    it(`puts a source point where the placement says (rotate ${rotate}, crop box ${cropBox})`, () => {
      const c = crop()
      const src = sourceInk(rotate, cropBox)
      const target = inkMatrix({ x0: 0, y0: 0, x1: 400, y1: 300 }, 0)
      const matrix = cropMatrix(c, src, target)
      // A point of the region as the viewer shows it, then as the PDF stores it.
      for (const view of [
        [20, 30],
        [120, 90],
        [70, 60],
      ] as const) {
        const user = applyAffine(src, [view[0], view[1]])
        const [x, y] = applyAffine(matrix, user)
        const wantX = c.x + (view[0] - c.rect[0]) * (c.width / c.rect[2])
        const wantY = c.y + (view[1] - c.rect[1]) * (c.height / c.rect[3])
        const [ex, ey] = applyAffine(target, [wantX, wantY])
        expect(x).toBeCloseTo(ex, 6)
        expect(y).toBeCloseTo(ey, 6)
      }
    })
  }

  it('clips the form to the region, in the source user space', () => {
    const box = cropEmbedBox(crop(), sourceInk(0))
    // Region x 20..120, y 30..90 from the top of a 300 pt page: bottom 210, top 270.
    expect(box).toEqual({ left: 20, right: 120, bottom: 210, top: 270 })
  })

  it('turns the clip box with the source page', () => {
    const box = cropEmbedBox(crop(), sourceInk(90))
    expect(box.right - box.left).toBeCloseTo(60)
    expect(box.top - box.bottom).toBeCloseTo(100)
  })
})

describe('exporting crops', () => {
  async function run(
    rotate: 0 | 90,
    annotations: boolean,
    pages: NotebookPage[] = [targetPage()],
    crops = [crop()],
  ) {
    const bytes = await sourcePdf(rotate)
    const board = {
      ...createEmptyBoard(),
      sources: [{ id: 's', hash: HASH, name: 'exam.pdf', pageCount: 1 }],
      pages,
      objects: crops,
    }
    const out = await exportPdf({
      board,
      sources: { [HASH]: bytes },
      options: { pages: null, annotations },
    })
    return PDFDocument.load(out)
  }

  const xObjects = (doc: PDFDocument, index: number): PDFDict[] => {
    const resources = doc.getPage(index).node.Resources()
    const dict = resources?.lookup(PDFName.of('XObject'), PDFDict)
    // The page's own paper (blank pages draw theirs as a form too) is not a crop.
    return dict
      ? dict
          .entries()
          .filter(([name]) => name.toString().startsWith('/Crop'))
          .map(([, v]) => (doc.context.lookup(v) as PDFRawStream).dict)
      : []
  }

  it('embeds the region as a clipped form, not a picture', async () => {
    const doc = await run(0, true)
    const forms = xObjects(doc, 0)
    expect(forms).toHaveLength(1)
    expect(forms[0]!.get(PDFName.of('Subtype'))).toBe(PDFName.of('Form'))
    const bbox = forms[0]!.lookup(PDFName.of('BBox'), PDFArray).asArray().map(Number)
    expect(bbox.map((n) => Math.round(n))).toEqual([20, 210, 120, 270])
    const matrix = forms[0]!.lookup(PDFName.of('Matrix'), PDFArray).asArray().map(Number)
    expect(matrix).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('exports crops even without annotations', async () => {
    const doc = await run(0, false)
    expect(xObjects(doc, 0)).toHaveLength(1)
  })

  it('stores one form for the same region pasted twice', async () => {
    const doc = await run(0, true, [targetPage()], [crop(), crop({ id: 'd', x: 10, y: 10 })])
    expect(xObjects(doc, 0)).toHaveLength(2)
    const refs = (
      doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).entries() as [
        PDFName,
        PDFRef,
      ][]
    )
      .filter(([name]) => name.toString().startsWith('/Crop'))
      .map(([, ref]) => ref)
    expect(new Set(refs.map((r) => r.toString())).size).toBe(1)
  })

  it('keeps working with a turned source and a turned page', async () => {
    const doc = await run(90, true, [{ ...targetPage(90) }])
    expect(doc.getPage(0).getRotation().angle).toBe(90)
    expect(xObjects(doc, 0)).toHaveLength(1)
  })

  it('reports a crop whose source is missing', async () => {
    const board = {
      ...createEmptyBoard(),
      sources: [{ id: 's', hash: HASH, name: 'exam.pdf', pageCount: 1 }],
      pages: [targetPage()],
      objects: [crop()],
    }
    await expect(
      exportPdf({ board, sources: {}, options: { pages: null, annotations: true } }),
    ).rejects.toMatchObject({ code: 'source' })
  })
})
