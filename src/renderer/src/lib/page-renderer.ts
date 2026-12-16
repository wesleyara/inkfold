/**
 * Renders notebook pages to bitmaps for the viewer and the thumbnail strip.
 *
 * - Each source PDF is loaded by pdf.js once and shared by every page that uses it.
 * - Page sizes are read once and remembered, so the viewer can lay out pages before drawing them.
 * - Bitmaps are kept in a pixel-bounded LRU cache; renders run a few at a time and a render that
 *   is no longer wanted (the page scrolled away) is skipped before it starts.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PageLink } from '@shared/links'
import type { CropObject, NotebookPage, PdfPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import type { TextRun } from '@shared/text-search'
import { BitmapCache } from './bitmap-cache'
import { pageTransform, rotatedSize } from './page-canvas'
import { readLinks } from './page-links'
import { drawPageTemplate } from './page-template-canvas'
import { readPageText } from './page-text'
import { destroyPdf, loadPdf } from './pdf'

/** Finds the bytes of the PDF a page comes from. */
export type SourceResolver = (page: {
  source: string
}) => { hash: string; bytes: Uint8Array } | null

/** Default bitmap budget: about 380 MB of RGBA pixels. */
export const DEFAULT_CACHE_PIXELS = 96_000_000

/** Renders in flight at once; pdf.js draws in one worker anyway, more would only queue there. */
const CONCURRENCY = 2

/**
 * Identifies what a page bitmap shows, so identical pages (the same PDF page twice, or blank
 * pages with the same template) share cached bitmaps. `null` if the page's source is missing.
 */
export function pageBitmapKey(page: NotebookPage, hash?: string | null): string | null {
  if (page.type === 'pdf') return hash ? `pdf:${hash}:${page.sourcePage}:${page.rotation}` : null
  const { template, size, rotation, background, spacing } = page
  return `blank:${JSON.stringify([template, size, rotation, background ?? null, spacing ?? null])}`
}

/** Pixels a rendered crop may have; a crop zoomed in far is drawn softer rather than huge. */
const MAX_CROP_PIXELS = 12_000_000

/** Identifies the region a crop shows, so the same region pasted twice shares its bitmaps. */
export function cropBitmapKey(crop: CropObject, hash: string): string {
  return `crop:${hash}:${crop.sourcePage}:${crop.rect.join(',')}`
}

export class PageRenderer {
  readonly cache: BitmapCache<HTMLCanvasElement>
  private readonly docs = new Map<string, Promise<PDFDocumentProxy>>()
  private readonly sizes = new Map<string, PageSize>()
  private readonly linkLists = new Map<string, Promise<PageLink[]>>()
  private readonly waiting: (() => void)[] = []
  private running = 0
  private destroyed = false

  constructor(
    private readonly resolve: SourceResolver,
    maxPixels = DEFAULT_CACHE_PIXELS,
  ) {
    this.cache = new BitmapCache(maxPixels)
  }

  /** Cache key of `page`'s bitmap, or `null` if its source is missing. */
  key(page: NotebookPage): string | null {
    return pageBitmapKey(page, page.type === 'pdf' ? this.resolve(page)?.hash : null)
  }

  /**
   * Size of `page` in points as the PDF shows it, before the user's rotation; `null` while a PDF
   * page's size is not known yet (see `loadBaseSize`).
   */
  baseSize(page: NotebookPage): PageSize | null {
    if (page.type === 'blank') return page.size
    const source = this.resolve(page)
    return source ? (this.sizes.get(`${source.hash}:${page.sourcePage}`) ?? null) : null
  }

  /** Reads (once) the size of a PDF page. Resolves `null` if the page cannot be read. */
  async loadBaseSize(page: NotebookPage): Promise<PageSize | null> {
    const known = this.baseSize(page)
    if (known || page.type !== 'pdf') return known
    const source = this.resolve(page)
    if (!source) return null
    try {
      const doc = await this.document(source.hash, source.bytes)
      const viewport = (await doc.getPage(page.sourcePage)).getViewport({ scale: 1 })
      const size: PageSize = [viewport.width, viewport.height]
      this.sizes.set(`${source.hash}:${page.sourcePage}`, size)
      return size
    } catch (error) {
      console.warn(`Could not read the size of page ${page.sourcePage}`, error)
      return null
    }
  }

  /** The links of a PDF page, read once; empty if they cannot be read. */
  links(page: PdfPage): Promise<PageLink[]> {
    const source = this.resolve(page)
    if (!source) return Promise.resolve([])
    const key = `${source.hash}:${page.sourcePage}`
    let links = this.linkLists.get(key)
    if (!links) {
      links = this.document(source.hash, source.bytes)
        .then((doc) => readLinks(doc, page.sourcePage))
        .catch((error: unknown) => {
          console.warn('Could not read the links of a page', error)
          this.linkLists.delete(key)
          return []
        })
      this.linkLists.set(key, links)
    }
    return links
  }

  /**
   * The text of a PDF page; `null` if it cannot be read. Not kept here: the search store does.
   */
  async text(page: PdfPage): Promise<TextRun[] | null> {
    const source = this.resolve(page)
    if (!source) return null
    try {
      const doc = await this.document(source.hash, source.bytes)
      return await readPageText(doc, page.sourcePage)
    } catch (error) {
      console.warn('Could not read the text of a page', error)
      return null
    }
  }

  private document(hash: string, bytes: Uint8Array): Promise<PDFDocumentProxy> {
    let doc = this.docs.get(hash)
    if (!doc) {
      doc = loadPdf(bytes)
      // A failed load is forgotten, so a later attempt can retry.
      doc.catch(() => this.docs.delete(hash))
      this.docs.set(hash, doc)
    }
    return doc
  }

  private async slot(): Promise<void> {
    if (this.running < CONCURRENCY) {
      this.running += 1
      return
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve))
  }

  private release(): void {
    const next = this.waiting.shift()
    if (next) next()
    else this.running -= 1
  }

  /**
   * A bitmap of `page`, `width` pixels wide (height from the page's shape). Served from the cache
   * when possible. Resolves `null` if `signal` aborted before the render started, or the page
   * cannot be drawn.
   */
  async render(
    page: NotebookPage,
    width: number,
    signal?: AbortSignal,
  ): Promise<HTMLCanvasElement | null> {
    const key = this.key(page)
    if (!key) return null
    const cached = this.cache.get(key, width)
    if (cached) return cached
    await this.slot()
    try {
      if (signal?.aborted || this.destroyed) return null
      // Another request may have drawn it while this one waited.
      const ready = this.cache.get(key, width)
      if (ready) return ready
      const canvas = await this.draw(page, width)
      if (canvas && !this.destroyed) this.cache.set(key, canvas)
      return canvas
    } catch (error) {
      console.warn('Could not draw a page', error)
      return null
    } finally {
      this.release()
    }
  }

  /** Cache key of a crop's bitmap, or `null` if its source is missing. */
  cropKey(crop: CropObject): string | null {
    const source = this.resolve(crop)
    return source ? cropBitmapKey(crop, source.hash) : null
  }

  /**
   * A bitmap of the region a crop shows, `width` pixels wide. The page is drawn by pdf.js straight
   * at this size (not cut out of a page bitmap), so the region stays sharp however far it is zoomed.
   */
  async renderCrop(
    crop: CropObject,
    width: number,
    signal?: AbortSignal,
  ): Promise<HTMLCanvasElement | null> {
    const key = this.cropKey(crop)
    if (!key) return null
    const cached = this.cache.get(key, width)
    if (cached) return cached
    await this.slot()
    try {
      if (signal?.aborted || this.destroyed) return null
      const ready = this.cache.get(key, width)
      if (ready) return ready
      const source = this.resolve(crop)
      if (!source) return null
      const doc = await this.document(source.hash, source.bytes)
      const pdfPage = await doc.getPage(crop.sourcePage)
      const [x, y, w, h] = crop.rect
      const scale = Math.min(width, Math.sqrt((MAX_CROP_PIXELS * w) / h)) / w
      const viewport = pdfPage.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      await pdfPage.render({
        canvas,
        viewport,
        // Device pixels: moves the region to the corner of the canvas.
        transform: [1, 0, 0, 1, -x * scale, -y * scale],
      }).promise
      if (!this.destroyed) this.cache.set(key, canvas)
      return canvas
    } catch (error) {
      console.warn('Could not draw a crop', error)
      return null
    } finally {
      this.release()
    }
  }

  private async draw(page: NotebookPage, width: number): Promise<HTMLCanvasElement | null> {
    const canvas = document.createElement('canvas')
    if (page.type === 'blank') {
      const [w, h] = rotatedSize(page.size, page.rotation)
      canvas.width = width
      canvas.height = Math.max(1, Math.round((width * h) / w))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.save()
      const scale = pageTransform(ctx, page.size, page.rotation, canvas.width, canvas.height)
      drawPageTemplate(ctx, page.size, scale, page.template, page.background, page.spacing)
      ctx.restore()
      return canvas
    }
    const source = this.resolve(page)
    if (!source) return null
    const doc = await this.document(source.hash, source.bytes)
    const pdfPage = await doc.getPage(page.sourcePage)
    const rotation = (pdfPage.rotate + page.rotation) % 360
    const base = pdfPage.getViewport({ scale: 1, rotation })
    const viewport = pdfPage.getViewport({ scale: width / base.width, rotation })
    canvas.width = width
    canvas.height = Math.max(1, Math.round(viewport.height))
    await pdfPage.render({ canvas, viewport }).promise
    return canvas
  }

  /** Frees every loaded PDF and cached bitmap. The renderer must not be used afterwards. */
  async destroy(): Promise<void> {
    this.destroyed = true
    this.cache.clear()
    const docs = [...this.docs.values()]
    this.docs.clear()
    await Promise.all(docs.map((d) => d.then(destroyPdf, () => undefined)))
  }
}
