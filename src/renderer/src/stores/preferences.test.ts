import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkfoldApi } from '@shared/ipc'
import { DEFAULT_PREFERENCES, sanitizePreferences, type Preferences } from '@shared/preferences'
import { LEGACY_THEME_KEY, usePreferencesStore } from './preferences'

const setPreferences = vi.fn<(preferences: Preferences) => Promise<void>>(async () => {})
let saved: Preferences

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
  setPreferences.mockClear()
  saved = DEFAULT_PREFERENCES
  window.api = { getPreferences: async () => saved, setPreferences } as unknown as InkfoldApi
})

describe('preferences store', () => {
  it('loads what the main process saved', async () => {
    saved = { ...DEFAULT_PREFERENCES, theme: 'dark', invertPages: true }
    const store = usePreferencesStore()
    await store.load()
    expect(store.theme).toBe('dark')
    expect(store.invertPages).toBe(true)
    expect(setPreferences).not.toHaveBeenCalled()
  })

  it('keeps the default blank page template', async () => {
    saved = { ...DEFAULT_PREFERENCES, blankTemplate: 'grid' }
    const store = usePreferencesStore()
    expect(store.blankTemplate).toBe('plain')
    await store.load()
    expect(store.blankTemplate).toBe('grid')
    store.setBlankTemplate('dotted')
    expect(setPreferences).toHaveBeenLastCalledWith({
      ...DEFAULT_PREFERENCES,
      blankTemplate: 'dotted',
    })
  })

  it('reads an unknown blank page template as the default', () => {
    expect(sanitizePreferences({ blankTemplate: 'music' }).blankTemplate).toBe('plain')
    expect(sanitizePreferences({ blankTemplate: 'grid' }).blankTemplate).toBe('grid')
  })

  it('saves every change', () => {
    const store = usePreferencesStore()
    store.setInput('touch', 'draw')
    store.applyPreset('mouseNavigates')
    expect(setPreferences).toHaveBeenLastCalledWith({
      ...DEFAULT_PREFERENCES,
      input: { ...DEFAULT_PREFERENCES.input, mouse: 'pan' },
    })
  })

  it('saves the pen profile as a plain object', () => {
    const store = usePreferencesStore()
    store.setPen({ ...store.pen, buttons: [1], hasEraser: false })
    const sent = setPreferences.mock.lastCall![0]
    expect(structuredClone(sent).pen).toMatchObject({ buttons: [1], hasEraser: false })
  })

  it('moves the theme saved by earlier versions, once', async () => {
    localStorage.setItem(LEGACY_THEME_KEY, 'light')
    const store = usePreferencesStore()
    await store.load()
    expect(store.theme).toBe('light')
    expect(setPreferences).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(LEGACY_THEME_KEY)).toBeNull()
  })
})
