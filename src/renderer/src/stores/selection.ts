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
import { rotateImage } from '@shared/image'
import {
  isCrop,
  isImage,
  isMarkdown,
  type ImageObject,
  type CropObject,
  type MarkdownObject,
  isMark,
  isStroke,
  type NotebookPage,
  type StrokeObject,
  type TextObject,
} from '@shared/notebook'
import type { LayerMove } from '@shared/layers'
import { isOnLayer } from '@shared/page-layers'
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
    const page = notebook.board?.pages.find((p) => p.id === pageId.value)
    const layer = page ? notebook.writableLayer(page.id) : null
    // What is on a hidden, locked or inactive layer cannot be selected.
    if (ids.value.size === 0 || !page || !layer) return []
    return (notebook.board?.objects ?? []).filter(
      (o): o is Selectable =>
        (isStroke(o) || isMark(o) || isCrop(o) || isMarkdown(o) || isImage(o)) &&
        o.page === pageId.value &&
        ids.value.has(o.id) &&
        isOnLayer(page, o, layer),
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
    // An in-app copy replaces what the system clipboard held, so a picture copied earlier does not
    // win over this copy when pasting.
    void window.api?.clearClipboard?.()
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

  /** The selected pictures. */
  const images = computed(() => objects.value.filter((o): o is ImageObject => isImage(o)))

  /** Turns the selected pictures a quarter turn around their centers, as one undo step. */
  function rotateImages(delta: 90 | -90): void {
    if (images.value.length === 0) return
    const turned = images.value.map((image) => rotateImage(image, delta))
    notebook.editStrokes('Rotate image', new Map(turned.map((next) => [next.id, [next]])))
  }

  /**
   * Puts pictures (file bytes) on the current page and selects them with the lasso. Returns how
   * many could not be used (not a supported picture, or too big).
   */
  async function insertImages(files: readonly Uint8Array[]): Promise<number> {
    const { added, skipped } = await notebook.insertImages(files)
    if (added.length > 0) {
      ink.tool = 'lasso'
      select(
        added[0]!.page,
        added.map((image) => image.id),
      )
    }
    return skipped
  }

  /**
   * Mod+V: a picture on the system clipboard goes on the page; otherwise what was copied inside
   * the app is pasted. Returns whether anything was pasted.
   */
  async function pasteAny(): Promise<boolean> {
    // Reading the clipboard and decoding take a moment: a second press (or a held key) meanwhile
    // must not put the same pictures on the page again.
    if (pasting) return false
    pasting = true
    try {
      const pictures = await window.api.readClipboardImages().catch((): Uint8Array[] => [])
      if (pictures.length > 0 && (await insertImages(pictures)) < pictures.length) return true
      if (!canPaste.value) return false
      await paste()
      return true
    } finally {
      pasting = false
    }
  }
  let pasting = false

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
    if (!content || !target || !notebook.writableLayer(target.id)) return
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
    // A picture needs its bytes in this notebook's session (they may come from another notebook).
    const withAssets = await Promise.all(
      pastable.map(async (o) => (!isImage(o) || (await notebook.ensureAsset(o.asset)) ? o : null)),
    )
    if (notebook.id !== notebookId) return
    const ready = withAssets.filter((o): o is Selectable => o !== null)
    if (ready.length === 0) return
    const times = pasted.get(target.id) ?? 0
    pasted.set(target.id, times + 1)
    const added = placeObjects(
      ready,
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
    pasteAny,
    images,
    rotateImages,
    insertImages,
  }
})
