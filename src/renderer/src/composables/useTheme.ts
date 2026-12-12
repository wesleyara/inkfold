import { computed, ref, watch } from 'vue'

export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'pdf-board:theme'

function readStored(): ThemePreference {
  const value = globalThis.localStorage?.getItem(STORAGE_KEY)
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

const preference = ref<ThemePreference>(readStored())
const systemDark = ref(false)
let initialized = false

/** Resolves a preference against the OS setting. */
export function resolveTheme(pref: ThemePreference, prefersDark: boolean): 'light' | 'dark' {
  if (pref === 'system') return prefersDark ? 'dark' : 'light'
  return pref
}

function init(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  systemDark.value = media?.matches ?? false
  media?.addEventListener('change', (event) => {
    systemDark.value = event.matches
  })
  watch(
    () => resolveTheme(preference.value, systemDark.value),
    (theme) => document.documentElement.classList.toggle('dark', theme === 'dark'),
    { immediate: true },
  )
  watch(preference, (value) => globalThis.localStorage?.setItem(STORAGE_KEY, value))
}

/**
 * App-wide theme state. Applies the `.dark` class on <html>; the preferences
 * card will later persist this through the main process instead of localStorage.
 */
export function useTheme() {
  init()
  const theme = computed(() => resolveTheme(preference.value, systemDark.value))
  function setPreference(value: ThemePreference): void {
    preference.value = value
  }
  function toggle(): void {
    preference.value = theme.value === 'dark' ? 'light' : 'dark'
  }
  return { preference, theme, setPreference, toggle }
}
