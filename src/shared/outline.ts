/**
 * The outline (table of contents) of a source PDF, as kept in `board.json`. It is captured from the
 * PDF when it is imported, because a save copies only the used pages into a new PDF, which has no
 * outline. Pure: reading it with pdf.js is `lib/pdf-outline.ts` in the renderer.
 */

export interface OutlineEntry {
  title: string
  /** 1-based page inside the source; `null` if the entry has no page in the stored PDF. */
  page: number | null
  /** The PDF asks for the entry to start closed. */
  collapsed?: true
  children?: OutlineEntry[]
}

/** Deeper entries are dropped, so a broken file cannot overflow the stack. */
export const MAX_OUTLINE_DEPTH = 32

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Reads a saved outline leniently: a broken entry is skipped, never failing the notebook. */
export function parseOutline(raw: unknown, pageCount: number, depth = 0): OutlineEntry[] {
  if (!Array.isArray(raw) || depth >= MAX_OUTLINE_DEPTH) return []
  return raw.flatMap((value): OutlineEntry[] => {
    if (!isObject(value) || typeof value['title'] !== 'string') return []
    const page = value['page']
    const valid = Number.isInteger(page) && (page as number) >= 1 && (page as number) <= pageCount
    const children = parseOutline(value['children'], pageCount, depth + 1)
    return [
      {
        title: value['title'],
        page: valid ? (page as number) : null,
        ...(value['collapsed'] === true ? { collapsed: true as const } : {}),
        ...(children.length > 0 ? { children } : {}),
      },
    ]
  })
}

/** Renumbers the pages of an outline; pages missing from `numbers` were dropped. */
export function remapOutline(
  entries: readonly OutlineEntry[],
  numbers: ReadonlyMap<number, number>,
): OutlineEntry[] {
  return entries.map((entry) => ({
    ...entry,
    page: entry.page === null ? null : (numbers.get(entry.page) ?? null),
    ...(entry.children ? { children: remapOutline(entry.children, numbers) } : {}),
  }))
}

export interface OutlineRow {
  /** Position in the tree, such as `0.2.1`. */
  key: string
  depth: number
  title: string
  /** Notebook page index the entry goes to; `null` if that page is not in the notebook. */
  target: number | null
  hasChildren: boolean
  open: boolean
}

/**
 * The sources worth listing: those with a page in the notebook and an outline to show. Grouping is
 * decided by how many are left.
 */
export function outlinedSources<T extends { id: string; outline?: OutlineEntry[] }>(
  sources: readonly T[],
  usedSources: { has: (id: string) => boolean },
): T[] {
  return sources.filter((source) => usedSources.has(source.id) && !!source.outline?.length)
}

/** The visible rows of a tree, top to bottom. */
export function outlineRows(
  entries: readonly OutlineEntry[],
  targetOf: (sourcePage: number) => number | undefined,
  isOpen: (key: string, entry: OutlineEntry) => boolean,
  depth = 0,
  prefix = '',
): OutlineRow[] {
  return entries.flatMap((entry, index) => {
    const key = `${prefix}${index}`
    const hasChildren = (entry.children?.length ?? 0) > 0
    const open = hasChildren && isOpen(key, entry)
    const row: OutlineRow = {
      key,
      depth,
      title: entry.title,
      target: entry.page === null ? null : (targetOf(entry.page) ?? null),
      hasChildren,
      open,
    }
    return open
      ? [row, ...outlineRows(entry.children!, targetOf, isOpen, depth + 1, `${key}.`)]
      : [row]
  })
}
