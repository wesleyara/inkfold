<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import HomePage from './components/HomePage.vue'
import NotebookPage from './components/NotebookPage.vue'
import { useTheme } from './composables/useTheme'
import { matchesShortcut } from './lib/shortcut'
import { useNotebookStore } from './stores/notebook'

useTheme()
const { t } = useI18n()
const notebook = useNotebookStore()

// Dev-only design system catalog at #/catalog; tree-shaken from production builds.
const CatalogPage = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./dev/CatalogPage.vue'))
  : null
const hash = ref(window.location.hash)
const onHashChange = (): void => {
  hash.value = window.location.hash
}

/** File shortcuts, available on every screen. */
function onKeydown(event: KeyboardEvent): void {
  const defaultName = t('notebook.defaultFileName')
  const actions: [string, () => unknown][] = [
    ['Mod+N', () => notebook.create()],
    ['Mod+O', () => notebook.open()],
    ['Mod+Shift+N', () => notebook.isOpen && notebook.addBlankPageQuick()],
    ['Mod+Shift+S', () => notebook.isOpen && notebook.save({ defaultName, saveAs: true })],
    ['Mod+S', () => notebook.isOpen && notebook.save({ defaultName })],
  ]
  const match = actions.find(([shortcut]) => matchesShortcut(event, shortcut))
  if (!match) return
  event.preventDefault()
  void match[1]()
}

/** A file dropped outside a drop target would make the window navigate to it. */
const blockDrop = (event: DragEvent): void => event.preventDefault()

window.addEventListener('hashchange', onHashChange)
window.addEventListener('dragover', blockDrop)
window.addEventListener('drop', blockDrop)
window.addEventListener('keydown', onKeydown)
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange)
  window.removeEventListener('dragover', blockDrop)
  window.removeEventListener('drop', blockDrop)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <TooltipProvider :delay-duration="500" :skip-delay-duration="200">
    <component :is="CatalogPage" v-if="CatalogPage && hash === '#/catalog'" />
    <NotebookPage v-else-if="notebook.isOpen" :key="notebook.id ?? undefined" />
    <HomePage v-else />
  </TooltipProvider>
</template>
