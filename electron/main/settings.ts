import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isAppLocale, type AppLocale } from '@shared/locales'
import { DEFAULT_PREFERENCES, sanitizePreferences, type Preferences } from '@shared/preferences'

/** Persisted user settings. New fields must be optional so old files keep loading. */
export interface Settings {
  /** Explicit language choice; `null` follows the system locale. */
  locale: AppLocale | null
  preferences: Preferences
}

export const DEFAULT_SETTINGS: Settings = { locale: null, preferences: DEFAULT_PREFERENCES }

/** Keeps only known, valid fields so a hand-edited or corrupt file cannot break the app. */
export function sanitizeSettings(raw: unknown): Settings {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  return {
    locale: isAppLocale(value['locale']) ? value['locale'] : null,
    preferences: sanitizePreferences(value['preferences']),
  }
}

export async function loadSettings(file: string): Promise<Settings> {
  try {
    return sanitizeSettings(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** Writes atomically (temp file + rename) so a crash never leaves a half-written file. */
export async function saveSettings(file: string, settings: Settings): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await writeFile(tmp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
  await rename(tmp, file)
}

/** In-memory cache over the settings file, used by the IPC handlers. */
export function createSettingsStore(file: string) {
  let cache: Promise<Settings> | null = null
  const get = (): Promise<Settings> => (cache ??= loadSettings(file))
  /** Updates run one at a time: each builds on the previous one, and they share a temp file. */
  let queue: Promise<unknown> = Promise.resolve()
  return {
    get,
    update(patch: Partial<Settings>): Promise<Settings> {
      const run = queue.then(async () => {
        const next = sanitizeSettings({ ...(await get()), ...patch })
        cache = Promise.resolve(next)
        await saveSettings(file, next)
        return next
      })
      queue = run.catch(() => {})
      return run
    },
  }
}
