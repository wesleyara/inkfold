import { describe, expect, it } from 'vitest'
import { isAppLocale, LOCALE_NAMES, resolveLocale, SUPPORTED_LOCALES } from './locales'

describe('resolveLocale', () => {
  it('matches supported locales exactly, ignoring case and underscores', () => {
    expect(resolveLocale('pt-BR')).toBe('pt-BR')
    expect(resolveLocale('pt_br')).toBe('pt-BR')
    expect(resolveLocale('zh-CN')).toBe('zh-CN')
    expect(resolveLocale('de')).toBe('de')
  })

  it('falls back to the base language', () => {
    expect(resolveLocale('pt-PT')).toBe('pt-BR')
    expect(resolveLocale('es-MX')).toBe('es')
    expect(resolveLocale('fr-CA')).toBe('fr')
    expect(resolveLocale('de-AT')).toBe('de')
    expect(resolveLocale('it-CH')).toBe('it')
    expect(resolveLocale('en-GB')).toBe('en')
    expect(resolveLocale('zh-Hans-CN')).toBe('zh-CN')
    expect(resolveLocale('zh-TW')).toBe('zh-CN')
  })

  it('uses English for unknown or empty tags', () => {
    expect(resolveLocale('ja-JP')).toBe('en')
    expect(resolveLocale('')).toBe('en')
    expect(resolveLocale(undefined)).toBe('en')
    expect(resolveLocale(null)).toBe('en')
  })
})

describe('locale metadata', () => {
  it('ships the 7 locales with native names', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'pt-BR', 'es', 'it', 'fr', 'de', 'zh-CN'])
    for (const locale of SUPPORTED_LOCALES) expect(LOCALE_NAMES[locale]).toBeTruthy()
  })

  it('validates locale values', () => {
    expect(isAppLocale('fr')).toBe(true)
    expect(isAppLocale('fr-FR')).toBe(false)
    expect(isAppLocale(42)).toBe(false)
  })
})
