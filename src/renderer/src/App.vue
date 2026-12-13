<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import HomePage from './components/HomePage.vue'
import NotebookPage from './components/NotebookPage.vue'
import UnsavedChangesDialog from './components/UnsavedChangesDialog.vue'
import { useUnsavedGuard } from './composables/useUnsavedGuard'
import { useTheme } from './composables/useTheme'
import { matchesShortcut } from './lib/shortcut'
import { useInkStore } from './stores/ink'
import { useNotebookStore } from './stores/notebook'

useTheme()
const { t } = useI18n()
const notebook = useNotebookStore()
const ink = useInkStore()
const { prompting, saving, save: saveAndClose, discard, cancel: keepOpen } = useUnsavedGuard()

// Dev-only design system catalog at #/catalog; tree-shaken from production builds.
const CatalogPage = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./dev/CatalogPage.vue'))
  : null
const hash = ref(window.location.hash)
const onHashChange = (): void => {
  hash.value = window.location.hash
}

/** Typing in a field keeps its own undo and keys. */
const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** File and edit shortcuts, available on every screen. */
function onKeydown(event: KeyboardEvent): void {
  // The dialog decides about the notebook as it is now: no edits or file commands under it.
  if (prompting.value) return
  const defaultName = t('notebook.defaultFileName')
  const open = notebook.isOpen
  const editing = open && !isTextField(event.target)
  const pages = (): string[] => notebook.targetPageIds()
  const actions: [string, () => unknown][] = [
    ['Mod+N', () => notebook.create()],
    ['Mod+O', () => notebook.open()],
    ['Mod+Shift+N', () => open && notebook.addBlankPageQuick()],
    ['Mod+Shift+S', () => open && notebook.save({ defaultName, saveAs: true })],
    ['Mod+S', () => open && notebook.save({ defaultName })],
    ...(editing
      ? ([
          ['Mod+Z', () => notebook.undo()],
          ['Mod+Shift+Z', () => notebook.redo()],
          ['Mod+Y', () => notebook.redo()],
          ['Mod+D', () => notebook.duplicatePages(pages())],
          ['Mod+]', () => notebook.rotatePages(pages(), 90)],
          ['Mod+[', () => notebook.rotatePages(pages(), -90)],
          ['P', () => (ink.tool = 'pen')],
          ['H', () => (ink.tool = 'highlighter')],
          ['E', () => (ink.tool = 'eraser')],
        ] satisfies [string, () => unknown][])
      : []),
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
    <UnsavedChangesDialog
      :open="prompting"
      :saving="saving"
      @save="saveAndClose(t('notebook.defaultFileName'))"
      @discard="discard"
      @cancel="keepOpen"
    />
  </TooltipProvider>
</template>
