/** Draws pages of PDFs that cannot be copied into the export, as JPEG pictures (see `exportPdf`). */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { RasterImage, SourceRasterizer } from '@shared/pdf-export'
import { destroyPdf, loadPdf } from './pdf'

/** Resolution of the pictures: a page of a protected exam stays readable when printed. */
export const RASTER_DPI = 200
const JPEG_QUALITY = 0.9
/** Keeps a huge page (a poster) from exhausting memory. */
const MAX_PIXELS = 48_000_000

/** Pixels per view point: `RASTER_DPI`, lowered when the area would pass `MAX_PIXELS`. */
export function rasterScale(width: number, height: number): number {
  const wanted = RASTER_DPI / 72
  return Math.min(wanted, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)))
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('Could not encode the page picture'))
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
}

export function createSourceRasterizer(sources: Record<string, Uint8Array>): SourceRasterizer {
  const documents = new Map<string, Promise<PDFDocumentProxy>>()
  const open = (hash: string): Promise<PDFDocumentProxy> => {
    let doc = documents.get(hash)
    if (!doc) {
      const bytes = sources[hash]
      if (!bytes) return Promise.reject(new Error('Missing source'))
      doc = loadPdf(bytes)
      documents.set(hash, doc)
    }
    return doc
  }

  async function draw(
    hash: string,
    pageNumber: number,
    rect: readonly [number, number, number, number] | null,
  ): Promise<RasterImage> {
    const page = await (await open(hash)).getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const [x, y, w, h] = rect ?? [0, 0, base.width, base.height]
    const scale = rasterScale(w, h)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    await page.render({
      canvas,
      viewport: page.getViewport({ scale }),
      // Device pixels: moves the region to the corner of the canvas.
      transform: [1, 0, 0, 1, -x * scale, -y * scale],
    }).promise
    const jpeg = await toJpeg(canvas)
    canvas.width = canvas.height = 0
    return { jpeg, width: w, height: h }
  }

  return {
    page: (source, pageNumber) => draw(source.hash, pageNumber, null),
    region: (source, pageNumber, rect) => draw(source.hash, pageNumber, rect),
    async dispose() {
      const open = [...documents.values()]
      documents.clear()
      await Promise.all(open.map(async (doc) => destroyPdf(await doc).catch(() => undefined)))
    },
  }
}
