/** Reads the outline of a PDF with pdf.js, resolving each destination to a page number. */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import { MAX_OUTLINE_DEPTH, type OutlineEntry } from '@shared/outline'

type Item = NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>[number]

/** 1-based page a destination points at, or `null` (web links, actions, broken destinations). */
export async function destinationPage(
  doc: PDFDocumentProxy,
  dest: Item['dest'],
): Promise<number | null> {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    const target: unknown = explicit?.[0]
    if (target === null || target === undefined) return null
    const index =
      typeof target === 'number'
        ? target
        : await doc.getPageIndex(target as Parameters<PDFDocumentProxy['getPageIndex']>[0])
    return index >= 0 && index < doc.numPages ? index + 1 : null
  } catch {
    return null
  }
}

async function convert(
  doc: PDFDocumentProxy,
  items: readonly Item[],
  depth: number,
): Promise<OutlineEntry[]> {
  if (depth >= MAX_OUTLINE_DEPTH) return []
  // Siblings at once: each destination takes a round trip or two to the worker.
  return Promise.all(
    items.map(async (item): Promise<OutlineEntry> => {
      const [page, children] = await Promise.all([
        destinationPage(doc, item.dest),
        convert(doc, item.items as Item[], depth + 1),
      ])
      return {
        title: item.title.trim(),
        page,
        // A negative count is how a PDF says an entry starts closed.
        ...(children.length > 0 && (item.count ?? 0) < 0 ? { collapsed: true as const } : {}),
        ...(children.length > 0 ? { children } : {}),
      }
    }),
  )
}

/** The outline of `doc`; empty if it has none or it cannot be read. */
export async function readOutline(doc: PDFDocumentProxy): Promise<OutlineEntry[]> {
  try {
    return await convert(doc, (await doc.getOutline()) ?? [], 0)
  } catch (error) {
    console.warn('Could not read the outline', error)
    return []
  }
}
