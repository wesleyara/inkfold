/** Thin pdf.js wrapper: loading a PDF with classified errors, and drawing a page to a canvas. */

import type { PDFDocumentProxy } from 'pdfjs-dist'

/** Why a PDF could not be loaded: `password` for an encrypted file, `invalid` for anything else. */
export type PdfLoadErrorCode = 'password' | 'invalid'

export class PdfLoadError extends Error {
  constructor(
    readonly code: PdfLoadErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PdfLoadError'
  }
}

/** Maps a pdf.js failure to a `PdfLoadError`. pdf.js names its exceptions, so match on that. */
export function classifyPdfError(error: unknown): PdfLoadError {
  if (error instanceof PdfLoadError) return error
  const name = (error as { name?: string } | null)?.name
  const message = error instanceof Error ? error.message : String(error)
  return new PdfLoadError(name === 'PasswordException' ? 'password' : 'invalid', message)
}

async function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  return pdfjs
}

/** Opens a PDF from its bytes (which are copied: pdf.js takes ownership of what it is given). */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs()
  try {
    return await pdfjs.getDocument({ data: bytes.slice() }).promise
  } catch (error) {
    throw classifyPdfError(error)
  }
}

/** Frees a document and its worker. Safe to call more than once. */
export async function destroyPdf(doc: PDFDocumentProxy): Promise<void> {
  await doc.loadingTask.destroy()
}

/** Draws page `pageNumber` (1-based) into `canvas`, `width` CSS pixels wide at the given ratio. */
export async function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  width: number,
  pixelRatio = 2,
): Promise<void> {
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: (width * pixelRatio) / base.width })
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport }).promise
}

/** Size in points of page `pageNumber` (1-based) as the PDF shows it, before any user rotation. */
export async function readPdfPageSize(
  bytes: Uint8Array,
  pageNumber: number,
): Promise<[number, number]> {
  const doc = await loadPdf(bytes)
  try {
    const viewport = (await doc.getPage(pageNumber)).getViewport({ scale: 1 })
    return [viewport.width, viewport.height]
  } finally {
    await destroyPdf(doc)
  }
}
