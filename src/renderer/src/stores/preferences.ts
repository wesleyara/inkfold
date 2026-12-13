/**
 * App preferences (theme, page inversion, what each input does), saved by the main process.
 * `load()` runs before the app mounts, so they are there on the first paint.
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  DEFAULT_INPUT_MAPPING,
  INPUT_PRESETS,
  type InputAction,
  type InputMapping,
  type InputPreset,
  type InputSource,
} from '@shared/input'
import { DEFAULT_PREFERENCES, type Preferences, type ThemePreference } from '@shared/preferences'

/** Where the theme lived before the preferences moved to the main process. */
export const LEGACY_THEME_KEY = 'inkfold:theme'

export const usePreferencesStore = defineStore('preferences', () => {
  const theme = ref<ThemePreference>(DEFAULT_PREFERENCES.theme)
  const invertPages = ref(DEFAULT_PREFERENCES.invertPages)
  const input = ref<InputMapping>({ ...DEFAULT_INPUT_MAPPING })

  function persist(): void {
    const preferences: Preferences = {
      theme: theme.value,
      invertPages: invertPages.value,
      input: { ...input.value },
    }
    // Without the preload (plain Vite preview) the choice only lasts for the session.
    window.api?.setPreferences(preferences).catch((error: unknown) => console.error(error))
  }

  async function load(): Promise<void> {
    try {
      const saved = await window.api?.getPreferences()
      if (saved) {
        theme.value = saved.theme
        invertPages.value = saved.invertPages
        input.value = { ...saved.input }
      }
    } catch (error) {
      console.error(error)
    }
    const legacy = globalThis.localStorage?.getItem(LEGACY_THEME_KEY)
    if (!legacy) return
    globalThis.localStorage.removeItem(LEGACY_THEME_KEY)
    if (theme.value === 'system' && (legacy === 'light' || legacy === 'dark')) setTheme(legacy)
  }

  function setTheme(value: ThemePreference): void {
    theme.value = value
    persist()
  }

  function setInvertPages(value: boolean): void {
    invertPages.value = value
    persist()
  }

  function setInput(source: InputSource, action: InputAction): void {
    input.value = { ...input.value, [source]: action }
    persist()
  }

  function applyPreset(preset: InputPreset): void {
    input.value = { ...INPUT_PRESETS[preset] }
    persist()
  }

  return { theme, invertPages, input, load, setTheme, setInvertPages, setInput, applyPreset }
})
