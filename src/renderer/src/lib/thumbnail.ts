/**
 * Small image of a notebook's first page for the recent-notebooks screen: the PDF page (or the
 * template of a blank page) with the page's ink on top.
 */

import {
  isMark,
  isStroke,
  type Board,
  type NotebookPage,
  type StrokeObject,
} from '@shared/notebook'
import { firstThumbnailThatFits } from '@shared/recent-thumbnail'
import { drawInk, drawMarks, pageTransform, rotatedSize } from './page-canvas'
import { drawPageTemplate } from './page-template-canvas'

/** Thumbnail width in CSS pixels (the image is rendered at 2x). */
export const THUMBNAIL_WIDTH = 160
const PIXEL_RATIO = 2

/** Identifies what the thumbnail shows, to skip re-rendering when nothing visible changed. */
export function thumbnailKey(board: Board): string | null {
  const page = board.pages[0]
  if (!page) return null
  const strokes = board.objects.filter((o) => o.page === page.id)
  return JSON.stringify([page, strokes])
}

async function renderPdfPage(
  canvas: HTMLCanvasElement,
  bytes: Uint8Array,
  pageNumber: number,
  rotation: number,
): Promise<[number, number]> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  // pdf.js takes ownership of the buffer: hand it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() })
  try {
    const doc = await task.promise
    const page = await doc.getPage(pageNumber)
    const base = page.getViewport({ scale: 1, rotation: page.rotate + rotation })
    const scale = (THUMBNAIL_WIDTH * PIXEL_RATIO) / base.width
    const viewport = page.getViewport({ scale, rotation: page.rotate + rotation })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    // Strokes live in the page as the PDF shows it (its own /Rotate applied), before the user's rotation.
    const shown = page.getViewport({ scale: 1 })
    return [shown.width, shown.height]
  } finally {
    await task.destroy()
  }
}

function flattenedJpeg(source: HTMLCanvasElement, quality: number): string {
  const flat = document.createElement('canvas')
  flat.width = source.width
  flat.height = source.height
  const ctx = flat.getContext('2d')
  if (!ctx) return source.toDataURL('image/jpeg', quality)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, flat.width, flat.height)
  ctx.drawImage(source, 0, 0)
  return flat.toDataURL('image/jpeg', quality)
}

/** Renders the first page as a PNG data URL, or `null` if the notebook has no pages. */
export async function renderThumbnail(
  board: Board,
  sources: Record<string, Uint8Array>,
): Promise<string | null> {
  const page: NotebookPage | undefined = board.pages[0]
  if (!page) return null
  const canvas = document.createElement('canvas')

  let pageSize: [number, number]
  if (page.type === 'pdf') {
    const source = board.sources.find((s) => s.id === page.source)
    const bytes = source ? sources[source.hash] : undefined
    if (!bytes) return null
    pageSize = await renderPdfPage(canvas, bytes, page.sourcePage, page.rotation)
  } else {
    pageSize = page.size
    const [w, h] = rotatedSize(page.size, page.rotation)
    canvas.width = THUMBNAIL_WIDTH * PIXEL_RATIO
    canvas.height = Math.round((canvas.width * h) / w)
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // Strokes are stored in unrotated page coordinates: rotate the drawing to match the page.
  ctx.save()
  const scale = pageTransform(ctx, pageSize, page.rotation, canvas.width, canvas.height)
  // A blank page's template is drawn in page coordinates, so it turns with the page.
  if (page.type === 'blank') {
    drawPageTemplate(ctx, page.size, scale, page.template, page.background, page.spacing)
  }
  drawInk(
    ctx,
    board.objects.filter((o): o is StrokeObject => o.page === page.id && isStroke(o)),
    scale,
    page.type === 'blank' ? page.background : undefined,
  )
  drawMarks(ctx, board.objects.filter((o) => o.page === page.id && isMark(o)).filter(isMark), scale)
  ctx.restore()
  // A scanned or photo-heavy page as PNG is far over the size the recent list accepts, and the
  // image would be dropped silently: fall back to JPEG (flattened on white) until it fits.
  return firstThumbnailThatFits([
    () => canvas.toDataURL('image/png'),
    () => flattenedJpeg(canvas, 0.85),
    () => flattenedJpeg(canvas, 0.6),
    () => flattenedJpeg(canvas, 0.35),
  ])
}
