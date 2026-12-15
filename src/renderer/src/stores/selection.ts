/**
 * The ink selected with the lasso (strokes, shapes and text boxes of one page) and what was copied
 * from it. Kept outside the page components, which unmount when they scroll out of view.
 */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import {
  PASTE_OFFSET,
  placeObjects,
  recolorObject,
  type PageFrame,
  type Selectable,
} from '@shared/lasso'
import {
  isCrop,
  isMarkdown,
  type CropObject,
  type MarkdownObject,
  isMark,
  isStroke,
  type NotebookPage,
  type StrokeObject,
  type TextObject,
} from '@shared/notebook'
import type { LayerMove } from '@shared/layers'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'

interface Clipboard {
  objects: readonly Selectable[]
  /** Page they were copied from. */
  page: NotebookPage
  /**
   * Hash of each source the crops among them refer to, by source id. Another notebook may use the
   * same id for a different PDF, so a crop is only pasted where id and hash both match.
   */
  sources: ReadonlyMap<string, string>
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
  const objects = computed<Selectable[]>(() => {
    if (ids.value.size === 0) return []
    return (notebook.board?.objects ?? []).filter(
      (o): o is Selectable =>
        (isStroke(o) || isMark(o) || isCrop(o) || isMarkdown(o)) &&
        o.page === pageId.value &&
        ids.value.has(o.id),
    )
  })
  const hasSelection = computed(() => objects.value.length > 0)
  const canPaste = computed(() => clipboard.value !== null)

  function select(page: string, strokeIds: readonly string[]): void {
    pageId.value = page
    ids.value = new Set(strokeIds)
  }

  function clear(): void {
    pageId.value = null
    ids.value = new Set()
  }

  /** Moves the selected objects up or down in their layer, as one undo step. */
  function reorder(move: LayerMove): void {
    if (!hasSelection.value) return
    const ids = new Set(objects.value.map((o) => o.id))
    notebook.reorderLayers(ids, move)
  }

  function remove(): void {
    notebook.editStrokes('Delete ink', new Map(objects.value.map((s) => [s.id, []])))
    clear()
  }

  function recolor(color: string): void {
    const changed = objects.value
      .map((object) => ({ object, next: recolorObject(object, color) }))
      .filter(({ object, next }) => object !== next)
      .filter(({ object, next }) => (object as StrokeObject).color !== (next as StrokeObject).color)
    notebook.editStrokes('Recolor ink', new Map(changed.map(({ next }) => [next.id, [next]])))
  }

  /** The selected text boxes. */
  const texts = computed(() => objects.value.filter((o): o is TextObject => o.type === 'text'))

  const blocks = computed(() =>
    objects.value.filter((o): o is MarkdownObject => o.type === 'markdown' && o.kind === 'block'),
  )

  /** Takes the card (border and white paper) off the selected blocks, or puts it back. */
  function toggleBlockBorder(): void {
    if (blocks.value.length === 0) return
    const bordered = blocks.value.every((b) => b.border !== false)
    const changed = blocks.value.map(({ border: _border, ...rest }): MarkdownObject => {
      void _border
      return bordered ? { ...rest, border: false } : rest
    })
    notebook.editStrokes('Change block border', new Map(changed.map((next) => [next.id, [next]])))
  }

  /** Changes the font, size or color of the selected text boxes, as one undo step. */
  function restyleText(patch: Partial<Pick<TextObject, 'font' | 'size' | 'color'>>): void {
    const changed = texts.value
      .map((text) => ({ ...text, ...patch }))
      .filter((next, i) => JSON.stringify(next) !== JSON.stringify(texts.value[i]))
    notebook.editStrokes('Change text', new Map(changed.map((next) => [next.id, [next]])))
  }

  function copy(): void {
    const page = notebook.board?.pages.find((p) => p.id === pageId.value)
    if (!page || !hasSelection.value) return
    clipboard.value = { objects: objects.value, page, sources: sourceHashes() }
    // The original is already there: the first paste on its page must not cover it.
    pasted.clear()
    pasted.set(page.id, 1)
  }

  /** Hash of every source of the open notebook, by source id. */
  const sourceHashes = (): Map<string, string> =>
    new Map((notebook.board?.sources ?? []).map((s) => [s.id, s.hash]))

  /** Puts a region cut with the crop tool on the clipboard. */
  function copyCrop(crop: CropObject, page: NotebookPage): void {
    clipboard.value = { objects: [crop], page, sources: sourceHashes() }
    // The region is not on the board: the first paste may land exactly where it was cut, but one
    // step aside keeps it from hiding what it came from.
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
    // A crop needs its source PDF in this notebook: the same id and the same bytes.
    const here = sourceHashes()
    const pastable = content.objects.filter(
      (o) =>
        !isCrop(o) || (here.has(o.source) && here.get(o.source) === content.sources.get(o.source)),
    )
    if (pastable.length === 0) return
    const times = pasted.get(target.id) ?? 0
    pasted.set(target.id, times + 1)
    const added = placeObjects(
      pastable,
      source,
      { size, rotation: target.rotation },
      times * PASTE_OFFSET,
    ).map((object) => ({ ...object, id: crypto.randomUUID(), page: target.id }))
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
    objects,
    texts,
    hasSelection,
    canPaste,
    select,
    clear,
    remove,
    reorder,
    recolor,
    restyleText,
    blocks,
    toggleBlockBorder,
    copy,
    copyCrop,
    cut,
    paste,
  }
})
