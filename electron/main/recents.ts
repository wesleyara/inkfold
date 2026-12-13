import { readFile, stat } from 'node:fs/promises'
import type { RecentNotebook } from '@shared/ipc'
import { notebookName } from '@shared/notebook'
import { writeFileAtomic } from './atomic-write'

/** How many notebooks the start screen remembers. */
export const MAX_RECENTS = 12
/** Thumbnails bigger than this are dropped (they are meant to be a few KB). */
const MAX_THUMBNAIL_LENGTH = 256 * 1024
const THUMBNAIL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

export type RecentEntry = Omit<RecentNotebook, 'exists'>

const isValidThumbnail = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_THUMBNAIL_LENGTH && THUMBNAIL_RE.test(value)

/** Keeps only well-formed entries, newest first, without duplicates. */
export function sanitizeRecents(raw: unknown): RecentEntry[] {
  const list =
    typeof raw === 'object' && raw !== null && Array.isArray((raw as { entries?: unknown }).entries)
      ? ((raw as { entries: unknown[] }).entries as unknown[])
      : []
  const seen = new Set<string>()
  const entries: RecentEntry[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const e = item as Record<string, unknown>
    if (typeof e['path'] !== 'string' || !e['path'] || seen.has(e['path'])) continue
    const date = typeof e['lastOpenedAt'] === 'string' ? new Date(e['lastOpenedAt']) : null
    if (!date || Number.isNaN(date.getTime())) continue
    seen.add(e['path'])
    entries.push({
      path: e['path'],
      name: notebookName(e['path']),
      lastOpenedAt: date.toISOString(),
      thumbnail: isValidThumbnail(e['thumbnail']) ? e['thumbnail'] : null,
    })
  }
  entries.sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
  return entries.slice(0, MAX_RECENTS)
}

const fileExists = (path: string): Promise<boolean> =>
  stat(path).then(
    (s) => s.isFile(),
    () => false,
  )

/** Recent notebooks list stored as `recents.json` in the user data folder. */
export function createRecentsStore(file: string, now: () => Date = () => new Date()) {
  let cache: Promise<RecentEntry[]> | null = null
  // Writes are chained so that concurrent updates never interleave.
  let queue: Promise<unknown> = Promise.resolve()

  const load = (): Promise<RecentEntry[]> =>
    (cache ??= readFile(file, 'utf8')
      .then((text) => sanitizeRecents(JSON.parse(text)))
      .catch(() => []))

  function update(change: (entries: RecentEntry[]) => RecentEntry[]): Promise<void> {
    const run = queue.then(async () => {
      const next = sanitizeRecents({ entries: change(await load()) })
      cache = Promise.resolve(next)
      await writeFileAtomic(file, `${JSON.stringify({ entries: next }, null, 2)}\n`)
    })
    queue = run.catch(() => {})
    return run
  }

  return {
    async list(): Promise<RecentNotebook[]> {
      const entries = await load()
      return Promise.all(entries.map(async (e) => ({ ...e, exists: await fileExists(e.path) })))
    },
    /** Moves `path` to the top of the list (adding it if needed), keeping its thumbnail. */
    touch(path: string): Promise<void> {
      return update((entries) => {
        const previous = entries.find((e) => e.path === path)
        const entry: RecentEntry = {
          path,
          name: notebookName(path),
          lastOpenedAt: now().toISOString(),
          thumbnail: previous?.thumbnail ?? null,
        }
        return [entry, ...entries.filter((e) => e.path !== path)]
      })
    },
    /** Follows a renamed file, keeping its place and thumbnail. */
    rename(from: string, to: string): Promise<void> {
      return update((entries) =>
        entries
          .filter((e) => e.path === from || e.path !== to)
          .map((e) => (e.path === from ? { ...e, path: to } : e)),
      )
    },
    /** Adds a copy of `from` at the top of the list, with the same thumbnail. */
    addCopy(from: string, to: string): Promise<void> {
      return update((entries) => {
        const thumbnail = entries.find((e) => e.path === from)?.thumbnail ?? null
        const entry: RecentEntry = {
          path: to,
          name: notebookName(to),
          lastOpenedAt: now().toISOString(),
          thumbnail,
        }
        return [entry, ...entries.filter((e) => e.path !== to)]
      })
    },
    remove(path: string): Promise<void> {
      return update((entries) => entries.filter((e) => e.path !== path))
    },
    /** Stores the first-page image of a notebook already in the list. */
    setThumbnail(path: string, dataUrl: string): Promise<void> {
      if (!isValidThumbnail(dataUrl)) return Promise.resolve()
      return update((entries) =>
        entries.map((e) => (e.path === path ? { ...e, thumbnail: dataUrl } : e)),
      )
    },
  }
}

export type RecentsStore = ReturnType<typeof createRecentsStore>
