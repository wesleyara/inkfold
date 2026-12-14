/**
 * The ink selected with the lasso (strokes of one page) and the strokes copied from it. Kept
 * outside the page components, which unmount when they scroll out of view.
 */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { PASTE_OFFSET, placeStrokes, recolorStroke, type PageFrame } from '@shared/lasso'
import { isStroke, type NotebookPage, type StrokeObject } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'

interface Clipboard {
  strokes: readonly StrokeObject[]
  /** Page they were copied from. */
  page: NotebookPage
}

export const useSelectionStore = defineStore('selection', () => {
  const notebook = useNotebookStore()
  const ink = useInkStore()

  const pageId = ref<string | null>(null)
  const ids = shallowRef<ReadonlySet<string>>(new Set())
  /** Survives closing the notebook, so ink can be carried to another one. */
  const clipboard = shallowRef<Clipboard | null>(null)
  /** How many times the clipboard was pasted on each page, so copies do not stack. */
  const pasted = new Map<string, number>()

  /**
   * The selected strokes as they are on the board now. Ids that undo took away are kept, so redo
   * brings the selection back with them.
   */
  const strokes = computed<StrokeObject[]>(() => {
    if (ids.value.size === 0) return []
    return (notebook.board?.objects ?? []).filter(
      (o): o is StrokeObject => isStroke(o) && o.page === pageId.value && ids.value.has(o.id),
    )
  })
  const hasSelection = computed(() => strokes.value.length > 0)
  const canPaste = computed(() => clipboard.value !== null)

  function select(page: string, strokeIds: readonly string[]): void {
    pageId.value = page
    ids.value = new Set(strokeIds)
  }

  function clear(): void {
    pageId.value = null
    ids.value = new Set()
  }

  function remove(): void {
    notebook.editStrokes('Delete ink', new Map(strokes.value.map((s) => [s.id, []])))
    clear()
  }

  function recolor(color: string): void {
    const changed = strokes.value
      .map((stroke) => ({ stroke, next: recolorStroke(stroke, color) }))
      .filter(({ stroke, next }) => stroke.color !== next.color)
    notebook.editStrokes('Recolor ink', new Map(changed.map(({ next }) => [next.id, [next]])))
  }

  function copy(): void {
    const page = notebook.board?.pages.find((p) => p.id === pageId.value)
    if (!page || !hasSelection.value) return
    clipboard.value = { strokes: strokes.value, page }
    // The original is already there: the first paste on its page must not cover it.
    pasted.clear()
    pasted.set(page.id, 1)
  }

  function cut(): void {
    if (!hasSelection.value) return
    copy()
    // Nothing is left behind, so pasting back lands where the ink was.
    pasted.clear()
    remove()
  }

  /** Pastes onto the current page and selects the copy. */
  async function paste(): Promise<void> {
    const content = clipboard.value
    const target = notebook.board?.pages[notebook.currentPageIndex]
    if (!content || !target) return
    const notebookId = notebook.id
    const [from, to] = await Promise.all([
      notebook.pageSize(content.page),
      notebook.pageSize(target),
    ])
    // The source page may belong to a notebook that was closed: its size then stands for both.
    const size = to ?? from
    if (!size || notebook.id !== notebookId) return
    const source: PageFrame = { size: from ?? size, rotation: content.page.rotation }
    const times = pasted.get(target.id) ?? 0
    pasted.set(target.id, times + 1)
    const added = placeStrokes(
      content.strokes,
      source,
      { size, rotation: target.rotation },
      times * PASTE_OFFSET,
    ).map((stroke) => ({ ...stroke, id: crypto.randomUUID(), page: target.id }))
    notebook.addStrokes('Paste ink', added)
    ink.tool = 'lasso'
    select(
      target.id,
      added.map((s) => s.id),
    )
  }

  // A selection only makes sense while the lasso is out and its notebook is open.
  watch(
    () => [ink.tool, notebook.id] as const,
    () => clear(),
    { flush: 'sync' },
  )

  return {
    pageId,
    ids,
    strokes,
    hasSelection,
    canPaste,
    select,
    clear,
    remove,
    recolor,
    copy,
    cut,
    paste,
  }
})
