/** Links of PDF pages, as the viewer follows them. Pure: reading them is `lib/page-links.ts`. */

import type { NotebookPage } from './notebook'

export type LinkTarget =
  /** A page of the same PDF, 1-based; `null` if the stored PDF no longer has it. */
  { kind: 'page'; sourcePage: number | null } | { kind: 'url'; url: string }

export interface PageLink {
  /** `x`, `y`, `width`, `height` in points of the unrotated page, from its top left corner. */
  rect: [number, number, number, number]
  target: LinkTarget
}

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/** The URL if the app may hand it to the system, else `null`. Used by both processes. */
export function externalUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const parsed = new URL(url)
    return EXTERNAL_PROTOCOLS.has(parsed.protocol) ? parsed.href : null
  } catch {
    return null
  }
}

/** For each source, the first notebook page (index) showing each of its pages. */
export function firstPagesBySource(
  pages: readonly NotebookPage[],
): Map<string, Map<number, number>> {
  const map = new Map<string, Map<number, number>>()
  pages.forEach((page, index) => {
    if (page.type !== 'pdf') return
    let numbers = map.get(page.source)
    if (!numbers) map.set(page.source, (numbers = new Map()))
    if (!numbers.has(page.sourcePage)) numbers.set(page.sourcePage, index)
  })
  return map
}
