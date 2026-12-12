import { computed, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { DEFAULT_LOCALE, resolveLocale, type AppLocale } from '@shared/locales'
import de from '@/locales/de.json'
import en from '@/locales/en.json'
import es from '@/locales/es.json'
import fr from '@/locales/fr.json'
import it from '@/locales/it.json'
import ptBR from '@/locales/pt-BR.json'
import zhCN from '@/locales/zh-CN.json'

/** English is the source of truth for the message schema. */
export type MessageSchema = typeof en

export const messages: Record<AppLocale, MessageSchema> = {
  en,
  'pt-BR': ptBR,
  es,
  it,
  fr,
  de,
  'zh-CN': zhCN,
}

export function createAppI18n(locale: AppLocale = DEFAULT_LOCALE) {
  return createI18n<[MessageSchema], AppLocale, false>({
    legacy: false,
    locale,
    fallbackLocale: DEFAULT_LOCALE,
    messages,
  })
}

export type AppI18n = ReturnType<typeof createAppI18n>

/** Minimal persistence port so the locale logic can be tested without Electron. */
export interface LocaleBackend {
  getLocaleInfo(): Promise<{ system: string; preferred: AppLocale | null }>
  setLocale(locale: AppLocale | null): Promise<void>
}

/**
 * Locale state for the whole app: the user's explicit choice (or `null` to follow
 * the system) and the effective locale applied to vue-i18n and <html lang>.
 */
export function createLocaleController(i18n: AppI18n, backend: LocaleBackend) {
  const preferred = ref<AppLocale | null>(null)
  const systemLocale = ref<AppLocale>(DEFAULT_LOCALE)
  const effective = computed<AppLocale>(() => preferred.value ?? systemLocale.value)

  function apply(): void {
    i18n.global.locale.value = effective.value
    if (typeof document !== 'undefined') document.documentElement.lang = effective.value
  }

  return {
    preferred,
    systemLocale,
    effective,
    /** Loads the persisted choice and the OS locale. Call before mounting. */
    async init(): Promise<void> {
      try {
        const info = await backend.getLocaleInfo()
        systemLocale.value = resolveLocale(info.system)
        preferred.value = info.preferred
      } catch {
        systemLocale.value = resolveLocale(globalThis.navigator?.language)
      }
      apply()
    },
    /** Switches language immediately and persists it; `null` follows the system. */
    async setLocale(locale: AppLocale | null): Promise<void> {
      preferred.value = locale
      apply()
      await backend.setLocale(locale)
    },
  }
}

export type LocaleController = ReturnType<typeof createLocaleController>
