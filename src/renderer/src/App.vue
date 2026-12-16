<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import HomePage from './components/HomePage.vue'
import NotebookPage from './components/NotebookPage.vue'
import PreferencesDialog from './components/PreferencesDialog.vue'
import UnsavedChangesDialog from './components/UnsavedChangesDialog.vue'
import { useOpenRequests } from './composables/useOpenRequests'
import { usePreferencesDialog } from './composables/usePreferencesDialog'
import { useUnsavedGuard } from './composables/useUnsavedGuard'
import { useLayerCommands } from './composables/useLayerCommands'
import { useTheme } from './composables/useTheme'
import { matchesShortcut } from './lib/shortcut'
import { SHORTCUTS } from './lib/shortcuts'
import { useInkStore } from './stores/ink'
import { useMarkdownEditStore } from './stores/markdownEdit'
import { useNotebookStore } from './stores/notebook'
import { useSearchStore } from './stores/search'
import { useSelectionStore } from './stores/selection'

useTheme()
const { t } = useI18n()
const notebook = useNotebookStore()
const ink = useInkStore()
const markdownEdit = useMarkdownEditStore()
const selection = useSelectionStore()
const search = useSearchStore()
const layers = useLayerCommands()

function stepLayer(delta: 1 | -1): void {
  const page = notebook.board?.pages[notebook.currentPageIndex]
  if (page) layers.step(page.id, delta)
}
const { prompting, saving, save: saveAndClose, discard, cancel: keepOpen } = useUnsavedGuard()
const { open: preferencesOpen, show: showPreferences } = usePreferencesDialog()

// After the guard above, which answers for the notebook this may replace.
useOpenRequests()

// The question about unsaved changes comes first; two dialogs would stack.
watch(prompting, (value) => value && (preferencesOpen.value = false))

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
  // Taken by what has the focus (Delete on a thumbnail deletes the page, not the selected ink).
  if (event.defaultPrevented) return
  // The dialog decides about the notebook as it is now: no edits or file commands under it.
  if (prompting.value || preferencesOpen.value) return
  const defaultName = t('notebook.defaultFileName')
  const open = notebook.isOpen
  const editing = open && !isTextField(event.target)
  const pages = (): string[] => notebook.targetPageIds()
  const actions: [string, () => unknown][] = [
    [SHORTCUTS.preferences, showPreferences],
    [SHORTCUTS.newNotebook, () => notebook.create()],
    [SHORTCUTS.openNotebook, () => notebook.open()],
    [SHORTCUTS.blankPage, () => open && notebook.addBlankPageQuick()],
    [SHORTCUTS.saveAs, () => open && notebook.save({ defaultName, saveAs: true })],
    [SHORTCUTS.save, () => open && notebook.save({ defaultName })],
    ...(editing
      ? ([
          [SHORTCUTS.search, () => search.show()],
          [SHORTCUTS.searchNext, () => search.step(1)],
          [SHORTCUTS.searchPrevious, () => search.step(-1)],
          [SHORTCUTS.undo, () => notebook.undo()],
          [SHORTCUTS.redo, () => notebook.redo()],
          [SHORTCUTS.redoAlt, () => notebook.redo()],
          [SHORTCUTS.pageLayerAbove, () => stepLayer(1)],
          [SHORTCUTS.pageLayerBelow, () => stepLayer(-1)],
          [SHORTCUTS.duplicate, () => notebook.duplicatePages(pages())],
          [SHORTCUTS.rotateRight, () => notebook.rotatePages(pages(), 90)],
          [SHORTCUTS.rotateLeft, () => notebook.rotatePages(pages(), -90)],
          [SHORTCUTS.pen, () => (ink.tool = 'pen')],
          [SHORTCUTS.highlighter, () => (ink.tool = 'highlighter')],
          [SHORTCUTS.eraser, () => (ink.tool = 'eraser')],
          [SHORTCUTS.eraserType, () => ink.toggleEraserMode()],
          [SHORTCUTS.move, () => (ink.tool = 'move')],
          [SHORTCUTS.lasso, () => (ink.tool = 'lasso')],
          [SHORTCUTS.crop, () => (ink.tool = 'crop')],
          [SHORTCUTS.block, () => (ink.tool = 'block')],
          [SHORTCUTS.formula, () => void markdownEdit.insertFormula()],
          [SHORTCUTS.lassoShape, () => ink.toggleLassoMode()],
          [SHORTCUTS.shape, () => (ink.tool = 'shape')],
          [SHORTCUTS.text, () => (ink.tool = 'text')],
        ] satisfies [string, () => unknown][])
      : []),
    // Without a selection these keys keep whatever else they do.
    ...(editing && selection.hasSelection
      ? ([
          [SHORTCUTS.copy, () => selection.copy()],
          [SHORTCUTS.cut, () => selection.cut()],
          [SHORTCUTS.layerForward, () => selection.reorder('forward')],
          [SHORTCUTS.layerBackward, () => selection.reorder('backward')],
          [SHORTCUTS.deleteSelection, () => selection.remove()],
          ['Backspace', () => selection.remove()],
          [SHORTCUTS.deselect, () => selection.clear()],
        ] satisfies [string, () => unknown][])
      : []),
    // A picture on the system clipboard goes on the page; otherwise what was copied in the app.
    ...(editing
      ? ([[SHORTCUTS.paste, () => !event.repeat && selection.pasteAny()]] satisfies [
          string,
          () => unknown,
        ][])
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
    <PreferencesDialog v-model:open="preferencesOpen" />
    <UnsavedChangesDialog
      :open="prompting"
      :saving="saving"
      @save="saveAndClose(t('notebook.defaultFileName'))"
      @discard="discard"
      @cancel="keepOpen"
    />
  </TooltipProvider>
</template>
