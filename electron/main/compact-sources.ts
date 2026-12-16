/**
 * Shrinks the source PDFs to the pages a notebook uses, for writing only.
 *
 * The file is a compacted copy of what is in memory: the session and the renderer keep the whole
 * PDFs, so pages deleted and then brought back by undo are written again by the next save.
 */

import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import type {
  Board,
  CropObject,
  NotebookObject,
  NotebookPage,
  NotebookSource,
} from '@shared/notebook'
import { remapOutline } from '@shared/outline'
import { attachLinks, detachLinks } from '@shared/pdf-links'
import { sha256, usedAssets, type NotebookContents } from './notebook-archive'

interface CompactedPdf {
  hash: string
  bytes: Uint8Array
}

/**
 * The last result for each source PDF, keyed by the hash of the whole PDF, so autosave does not
 * run pdf-lib again while the set of used pages stays the same. `pdf` is `null` when the PDF has
 * to be kept whole.
 */
export type CompactionCache = Map<string, { pages: string; pdf: CompactedPdf | null }>

/**
 * Whether pdf.js draws the PDF using settings that live outside the pages and are not copied with
 * them: layers hidden by default, and forms whose fields are drawn by the viewer.
 */
function dependsOnCatalog(document: PDFDocument): boolean {
  const { catalog } = document
  const layers = catalog
    .lookupMaybe(PDFName.of('OCProperties'), PDFDict)
    ?.lookupMaybe(PDFName.of('D'), PDFDict)
  const hidden = layers?.lookupMaybe(PDFName.of('OFF'), PDFArray)
  if (hidden && hidden.size() > 0) return true
  // `BaseState /OFF` hides every layer that is not listed as on.
  const baseState = layers?.get(PDFName.of('BaseState'))
  if (baseState && baseState !== PDFName.of('ON')) return true
  const form = catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  return form?.lookupMaybe(PDFName.of('NeedAppearances'), PDFBool) === PDFBool.True
}

/** A new PDF with the given pages (1-based, ascending) of `bytes`. Throws if it cannot be trusted. */
async function extractPages(
  bytes: Uint8Array,
  pages: number[],
  pageCount: number,
): Promise<Uint8Array> {
  // Encrypted PDFs throw here: pdf-lib cannot decrypt, so copying would write unreadable pages.
  const source = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  })
  const all = source.getPages()
  if (all.length !== pageCount) throw new Error(`Expected ${pageCount} pages, found ${all.length}`)
  if (dependsOnCatalog(source)) throw new Error('The PDF has settings outside its pages')

  // Links between kept pages are pointed at the copies afterwards, and named ones become explicit,
  // as the copy has no catalog entries to name them.
  const indices = pages.map((page) => page - 1)
  detachLinks(source, indices)

  // A link to another page would drag that page, and everything it links to, into the copy.
  const used = new Set(pages)
  all.forEach((page, index) => {
    if (!used.has(index + 1)) source.context.assign(page.ref, source.context.obj({}))
  })

  // No metadata of its own, so the same pages always produce the same bytes.
  const target = await PDFDocument.create({ updateMetadata: false })
  const copied = await target.copyPages(source, indices)
  for (const page of copied) target.addPage(page)
  attachLinks(copied, new Map(copied.map((page, i) => [indices[i]!, page.ref])))
  return target.save()
}

async function compact(
  source: NotebookSource,
  bytes: Uint8Array,
  pages: number[],
  cache: CompactionCache,
): Promise<CompactedPdf | null> {
  const key = pages.join(',')
  const cached = cache.get(source.hash)
  if (cached?.pages === key) return cached.pdf

  let pdf: CompactedPdf | null = null
  try {
    const extracted = await extractPages(bytes, pages, source.pageCount)
    pdf = { hash: sha256(extracted), bytes: extracted }
  } catch (error) {
    console.warn(`Keeping the whole PDF "${source.name}":`, error)
  }
  cache.set(source.hash, { pages: key, pdf })
  return pdf
}

/**
 * The board and PDFs to write: each source holds only the pages some notebook page uses (their
 * `sourcePage` is renumbered to match), and unused sources are left out. Source and page ids do
 * not change, except that sources ending up with identical bytes are merged, as a board cannot
 * list the same hash twice. `board` and `sources` are not modified.
 */
export async function compactSources(
  board: Board,
  sources: ReadonlyMap<string, Uint8Array>,
  cache: CompactionCache = new Map(),
  assets: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<NotebookContents> {
  const written: NotebookSource[] = []
  const bytesByHash = new Map<string, Uint8Array>()
  /** Per original source id: the id to write and how its page numbers change. */
  const moves = new Map<string, { id: string; numbers: Map<number, number> | null }>()

  for (const source of board.sources) {
    // A crop keeps its source page alive even when no notebook page shows it any more.
    const used = [
      ...new Set([
        ...board.pages.flatMap((page) =>
          page.type === 'pdf' && page.source === source.id ? [page.sourcePage] : [],
        ),
        ...board.objects.flatMap((object) =>
          object.type === 'crop' && (object as CropObject).source === source.id
            ? [(object as CropObject).sourcePage]
            : [],
        ),
      ]),
    ].sort((a, b) => a - b)
    if (used.length === 0) continue

    const original = sources.get(source.hash)
    if (!original) throw new Error(`Missing bytes for source ${source.hash}`)

    const pdf =
      used.length === source.pageCount ? null : await compact(source, original, used, cache)
    const hash = pdf?.hash ?? source.hash
    const numbers = pdf ? new Map(used.map((page, index) => [page, index + 1])) : null

    const twin = written.find((other) => other.hash === hash)
    moves.set(source.id, { id: twin?.id ?? source.id, numbers })
    // The outline lives on the source, since the copied PDF has none: its page numbers move too.
    // An empty one is not worth writing: the renderer reads it again.
    const { outline, ...rest } = source
    const moved = outline?.length ? (numbers ? remapOutline(outline, numbers) : outline) : undefined
    if (twin) {
      if (moved) twin.outline ??= moved
      continue
    }
    written.push({
      ...rest,
      ...(pdf ? { hash, pageCount: used.length } : {}),
      ...(moved ? { outline: moved } : {}),
    })
    bytesByHash.set(hash, pdf?.bytes ?? original)
  }

  const pages = board.pages.map((page): NotebookPage => {
    if (page.type !== 'pdf') return page
    const move = moves.get(page.source)
    if (!move) return page
    const sourcePage = move.numbers?.get(page.sourcePage) ?? page.sourcePage
    return { ...page, source: move.id, sourcePage }
  })

  const objects = board.objects.map((object): NotebookObject => {
    if (object.type !== 'crop') return object
    const crop = object as CropObject
    const move = moves.get(crop.source)
    if (!move) return object
    return {
      ...crop,
      source: move.id,
      sourcePage: move.numbers?.get(crop.sourcePage) ?? crop.sourcePage,
    }
  })

  // Only the pictures some image object uses are written.
  const usedBytes = new Map<string, Uint8Array>()
  for (const hash of usedAssets(board)) {
    const bytes = assets.get(hash)
    if (!bytes) throw new Error(`Missing bytes for asset ${hash}`)
    usedBytes.set(hash, bytes)
  }

  return {
    board: { ...board, sources: written, pages, objects },
    sources: bytesByHash,
    assets: usedBytes,
  }
}
