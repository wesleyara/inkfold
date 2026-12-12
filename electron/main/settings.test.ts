// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSettingsStore, loadSettings, sanitizeSettings, saveSettings } from './settings'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pdf-board-settings-'))
  file = join(dir, 'nested', 'settings.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('sanitizeSettings', () => {
  it('keeps valid locales and drops anything else', () => {
    expect(sanitizeSettings({ locale: 'pt-BR', extra: 1 })).toEqual({ locale: 'pt-BR' })
    expect(sanitizeSettings({ locale: 'klingon' })).toEqual({ locale: null })
    expect(sanitizeSettings(null)).toEqual({ locale: null })
    expect(sanitizeSettings('nope')).toEqual({ locale: null })
  })
})

describe('loadSettings / saveSettings', () => {
  it('returns defaults when the file is missing or corrupt', async () => {
    expect(await loadSettings(file)).toEqual({ locale: null })
    await saveSettings(file, { locale: 'de' })
    await writeFile(file, '{ not json')
    expect(await loadSettings(file)).toEqual({ locale: null })
  })

  it('round-trips through disk, creating folders as needed', async () => {
    await saveSettings(file, { locale: 'zh-CN' })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ locale: 'zh-CN' })
    expect(await loadSettings(file)).toEqual({ locale: 'zh-CN' })
  })
})

describe('createSettingsStore', () => {
  it('persists updates and serves them from cache', async () => {
    const store = createSettingsStore(file)
    expect(await store.get()).toEqual({ locale: null })
    await store.update({ locale: 'fr' })
    expect(await store.get()).toEqual({ locale: 'fr' })
    expect(await createSettingsStore(file).get()).toEqual({ locale: 'fr' })
    await store.update({ locale: null })
    expect(await loadSettings(file)).toEqual({ locale: null })
  })
})
