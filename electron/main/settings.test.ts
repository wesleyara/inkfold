// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PREFERENCES } from '@shared/preferences'
import { createSettingsStore, loadSettings, sanitizeSettings, saveSettings } from './settings'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'inkfold-settings-'))
  file = join(dir, 'nested', 'settings.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const defaults = { locale: null, preferences: DEFAULT_PREFERENCES }
const withLocale = (locale: 'de' | 'fr' | 'zh-CN') => ({ ...defaults, locale })

describe('sanitizeSettings', () => {
  it('keeps valid locales and drops anything else', () => {
    expect(sanitizeSettings({ locale: 'pt-BR', extra: 1 })).toEqual({
      ...defaults,
      locale: 'pt-BR',
    })
    expect(sanitizeSettings({ locale: 'klingon' })).toEqual(defaults)
    expect(sanitizeSettings(null)).toEqual(defaults)
    expect(sanitizeSettings('nope')).toEqual(defaults)
  })

  it('keeps valid preferences field by field', () => {
    const { preferences } = sanitizeSettings({
      preferences: { theme: 'dark', invertPages: 'yes', input: { mouse: 'pan', pen: 'none' } },
    })
    expect(preferences).toEqual({
      theme: 'dark',
      invertPages: false,
      input: { ...DEFAULT_PREFERENCES.input, mouse: 'pan' },
      pen: { ...DEFAULT_PREFERENCES.pen, tip: 'draw' },
      blankTemplate: 'plain',
    })
  })
})

describe('loadSettings / saveSettings', () => {
  it('returns defaults when the file is missing or corrupt', async () => {
    expect(await loadSettings(file)).toEqual(defaults)
    await saveSettings(file, withLocale('de'))
    await writeFile(file, '{ not json')
    expect(await loadSettings(file)).toEqual(defaults)
  })

  it('round-trips through disk, creating folders as needed', async () => {
    await saveSettings(file, withLocale('zh-CN'))
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(withLocale('zh-CN'))
    expect(await loadSettings(file)).toEqual(withLocale('zh-CN'))
  })
})

describe('createSettingsStore', () => {
  it('persists updates and serves them from cache', async () => {
    const store = createSettingsStore(file)
    expect(await store.get()).toEqual(defaults)
    await store.update({ locale: 'fr' })
    expect(await store.get()).toEqual(withLocale('fr'))
    expect(await createSettingsStore(file).get()).toEqual(withLocale('fr'))
    await store.update({ locale: null })
    expect(await loadSettings(file)).toEqual(defaults)
  })

  it('survives updates made at the same time', async () => {
    const store = createSettingsStore(file)
    await Promise.all([
      store.update({ locale: 'de' }),
      store.update({ preferences: { ...DEFAULT_PREFERENCES, theme: 'dark' } }),
      store.update({ locale: 'fr' }),
    ])
    expect(await loadSettings(file)).toEqual({
      locale: 'fr',
      preferences: { ...DEFAULT_PREFERENCES, theme: 'dark' },
    })
  })
})
