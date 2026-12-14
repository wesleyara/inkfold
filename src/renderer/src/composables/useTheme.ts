import { computed, ref, watch } from 'vue'
import type { ThemePreference } from '@shared/preferences'
import { usePreferencesStore } from '@/stores/preferences'

export type { ThemePreference }

const systemDark = ref(false)
let listening = false

/** Resolves a preference against the OS setting. */
export function resolveTheme(pref: ThemePreference, prefersDark: boolean): 'light' | 'dark' {
  if (pref === 'system') return prefersDark ? 'dark' : 'light'
  return pref
}

function listen(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  systemDark.value = media?.matches ?? false
  media?.addEventListener('change', (event) => {
    systemDark.value = event.matches
  })
}

/**
 * App-wide theme state. Applies `.dark` on <html>, plus `.invert-pages` when the pages should be
 * shown inverted. The preference itself lives in the preferences store.
 */
export function useTheme() {
  listen()
  const preferences = usePreferencesStore()
  const preference = computed(() => preferences.theme)
  const theme = computed(() => resolveTheme(preferences.theme, systemDark.value))
  watch(
    [theme, () => preferences.invertPages],
    ([value, invert]) => {
      const root = document.documentElement.classList
      root.toggle('dark', value === 'dark')
      root.toggle('invert-pages', value === 'dark' && invert)
    },
    { immediate: true },
  )
  function setPreference(value: ThemePreference): void {
    preferences.setTheme(value)
  }
  function toggle(): void {
    setPreference(theme.value === 'dark' ? 'light' : 'dark')
  }
  return { preference, theme, setPreference, toggle }
}
