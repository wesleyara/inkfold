/** Locales shipped with the app. English is the source language and the fallback. */
export const SUPPORTED_LOCALES = ['en', 'pt-BR', 'es', 'it', 'fr', 'de', 'zh-CN'] as const

export type AppLocale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: AppLocale = 'en'

/** Native names, shown as-is in the language picker regardless of the UI language. */
export const LOCALE_NAMES: Record<AppLocale, string> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
  es: 'Español',
  it: 'Italiano',
  fr: 'Français',
  de: 'Deutsch',
  'zh-CN': '简体中文',
}

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

/**
 * Maps an OS/browser locale tag (e.g. `pt-PT`, `es_MX`, `zh-Hans-CN`) to the closest
 * supported locale, falling back to English.
 */
export function resolveLocale(tag: string | null | undefined): AppLocale {
  if (!tag) return DEFAULT_LOCALE
  const normalized = tag.trim().replace(/_/g, '-').toLowerCase()
  const exact = SUPPORTED_LOCALES.find((l) => l.toLowerCase() === normalized)
  if (exact) return exact
  const language = normalized.split('-')[0]
  switch (language) {
    case 'pt':
      return 'pt-BR'
    case 'zh':
      return 'zh-CN'
    case 'en':
    case 'es':
    case 'it':
    case 'fr':
    case 'de':
      return language
    default:
      return DEFAULT_LOCALE
  }
}
