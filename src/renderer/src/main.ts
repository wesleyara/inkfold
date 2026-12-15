import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { createAppI18n, createLocaleController, type LocaleBackend } from './i18n'
import { LOCALE_CONTROLLER } from './i18n/useLocale'
import { loadTextMetrics } from '@shared/text-metrics'
import { usePreferencesStore } from './stores/preferences'
import './styles/base.css'

/** Outside Electron (plain Vite preview) there is no preload API: keep the choice in memory. */
const browserBackend: LocaleBackend = {
  getLocaleInfo: async () => ({ system: navigator.language, preferred: null }),
  setLocale: async () => {},
}

async function bootstrap(): Promise<void> {
  const i18n = createAppI18n()
  const locale = createLocaleController(i18n, window.api ?? browserBackend)
  await locale.init()
  // Text boxes wrap with the metrics of the PDF fonts, so the export matches the screen.
  await loadTextMetrics()

  const pinia = createPinia()
  await usePreferencesStore(pinia).load()

  createApp(App).use(pinia).use(i18n).provide(LOCALE_CONTROLLER, locale).mount('#app')
}

void bootstrap()
