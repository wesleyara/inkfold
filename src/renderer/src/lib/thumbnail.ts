/**
 * Small image of a notebook's first page for the recent-notebooks screen: the PDF page (or the
 * template of a blank page) with the page's strokes drawn on top as simple lines.
 */

import { isStroke, type Board, type NotebookPage, type StrokeObject } from '@shared/notebook'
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

function rotatedSize(width: number, height: number, rotation: number): [number, number] {
  return rotation % 180 === 0 ? [width, height] : [height, width]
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
    const unrotated = page.getViewport({ scale: 1, rotation: 0 })
    return [unrotated.width, unrotated.height]
  } finally {
    await task.destroy()
  }
}

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: StrokeObject[], scale: number): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.points
    if (!first) continue
    ctx.strokeStyle = stroke.color
    ctx.lineWidth = Math.max(stroke.width * scale, 0.75)
    ctx.beginPath()
    ctx.moveTo(first[0] * scale, first[1] * scale)
    for (const [x, y] of rest) ctx.lineTo(x * scale, y * scale)
    if (rest.length === 0) ctx.lineTo(first[0] * scale + 0.01, first[1] * scale)
    ctx.stroke()
  }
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
    const [w, h] = rotatedSize(page.size[0], page.size[1], page.rotation)
    canvas.width = THUMBNAIL_WIDTH * PIXEL_RATIO
    canvas.height = Math.round((canvas.width * h) / w)
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // Strokes are stored in unrotated page coordinates: rotate the drawing to match the page.
  const [w] = rotatedSize(pageSize[0], pageSize[1], page.rotation)
  const scale = canvas.width / w
  ctx.save()
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((page.rotation * Math.PI) / 180)
  ctx.translate((-pageSize[0] * scale) / 2, (-pageSize[1] * scale) / 2)
  // A blank page's template is drawn in page coordinates, so it turns with the page.
  if (page.type === 'blank') {
    drawPageTemplate(ctx, page.size, scale, page.template, page.background, page.spacing)
  }
  drawStrokes(
    ctx,
    board.objects.filter((o): o is StrokeObject => o.page === page.id && isStroke(o)),
    scale,
  )
  ctx.restore()
  return canvas.toDataURL('image/png')
}
