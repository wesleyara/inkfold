/**
 * The open notebook: its board (edited by the UI), save state and autosave.
 *
 * Source PDFs and the file path live in the main process; this store keeps a copy of the PDF
 * bytes for rendering and sends only the board when saving.
 */

import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, toRaw, watch } from 'vue'
import type { InkfoldApi, NotebookHandle, SaveNotebookOptions } from '@shared/ipc'
import {
  notebookName,
  type BlankPage,
  type Board,
  type ImageObject,
  type NotebookErrorCode,
  type NotebookObject,
  type NotebookPage,
  type NotebookSource,
  type PageLayer,
  type StrokeObject,
} from '@shared/notebook'
import type { OutlineEntry } from '@shared/outline'
import { isOnLayer, nextLayerId, pageLayers } from '@shared/page-layers'
import { replaceStrokes } from '@shared/ink'
import { reorderObjects, type LayerMove } from '@shared/layers'
import { MAX_IMAGE_BYTES, placeImage } from '@shared/image'
import { newMarkdown, pageBlockBox } from '@shared/markdown-block'
import type { PageSize, PageTemplate } from '@shared/page-template'
import {
  addBlankPage,
  BLANK_PREFERENCE_KEY,
  DEFAULT_BLANK_OPTIONS,
  displayedSize,
  neighborIndex,
  parseBlankOptions,
  type BlankPageOptions,
} from '@/lib/blank-pages'
import { usePreferencesStore } from './preferences'
import { createDebounced } from '@/lib/debounce'
import { History } from '@/lib/history'
import { assetBytes, inspectPicture, registerAsset } from '@/lib/image-assets'
import { addPdfPages, type InsertPosition, type PdfPageSelection } from '@/lib/import-pages'
import * as pageOps from '@/lib/page-operations'
import { readPdfPageSize } from '@/lib/pdf'
import { renderThumbnail, thumbnailKey } from '@/lib/thumbnail'

/** Quiet time after the last change before an autosave. */
export const AUTOSAVE_DELAY_MS = 1500

/** `saved`: on disk. `dirty`: changes not saved yet. `saving`: write in progress. `error`: last save failed. */
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

export interface OpenError {
  code: NotebookErrorCode
  path: string
}

type NotebookApi = Pick<
  InkfoldApi,
  | 'createNotebook'
  | 'openNotebook'
  | 'saveNotebook'
  | 'closeNotebook'
  | 'setRecentThumbnail'
  | 'addNotebookSource'
  | 'addNotebookAsset'
>

const api = (): NotebookApi => window.api

/** JSON copy: drops Vue proxies so the board can cross the IPC boundary. */
const snapshot = (board: Board): Board => JSON.parse(JSON.stringify(board)) as Board

/** A PDF picked in the import dialog, with the pages to add (1-based, in insertion order). */
export interface PdfImport {
  outline?: OutlineEntry[]
  name: string
  bytes: Uint8Array
  pageCount: number
  pages: number[]
}

/** What undo brings back: the page and object lists (shallow copies), and where the user was. */
interface BoardState {
  pages: NotebookPage[]
  objects: NotebookObject[]
  sources: NotebookSource[]
  current: string | null
  selection: string[]
}

const sameItems = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((item, i) => item === b[i])

export const useNotebookStore = defineStore('notebook', () => {
  const id = ref<string | null>(null)
  const path = ref<string | null>(null)
  const board = ref<Board | null>(null)
  const sources = shallowRef<Record<string, Uint8Array>>({})
  /** Picture bytes by hash, kept for undo and for copying them to another notebook. */
  const assets = shallowRef<Record<string, Uint8Array>>({})
  const saveState = ref<SaveState>('saved')
  const saveError = ref<string | null>(null)
  const openError = ref<OpenError | null>(null)
  /** Index of the page the user is on; imports go before or after it. */
  const currentPageIndex = ref(0)
  /** Pages selected in the thumbnail strip (ids, in page order). */
  const selection = ref<string[]>([])
  /** The layer drawn on, by page id. Where the user is, not part of the file or of undo. */
  const activeLayers = ref<Record<string, string>>({})

  const history = new History()
  /** Bumped on every history change, so `canUndo` / `canRedo` stay reactive. */
  const historyVersion = ref(0)
  const canUndo = computed(() => historyVersion.value >= 0 && history.canUndo)
  const canRedo = computed(() => historyVersion.value >= 0 && history.canRedo)

  /** Bumped on every board change; tells a finished save whether newer edits are pending. */
  let revision = 0
  /** Set while a board is being loaded, so loading does not count as a change. */
  let loading = false
  let lastThumbnail: string | null = null

  const isOpen = computed(() => id.value !== null)
  const name = computed(() => (path.value ? notebookName(path.value) : null))

  const autosave = createDebounced(() => save(), AUTOSAVE_DELAY_MS)

  watch(
    board,
    () => {
      if (loading || !board.value) return
      revision += 1
      if (saveState.value !== 'saving') saveState.value = 'dirty'
      // A never-saved notebook has nowhere to autosave to; it waits for an explicit save.
      if (path.value) autosave.schedule()
    },
    { deep: true, flush: 'sync' },
  )

  function load(handle: NotebookHandle): void {
    loading = true
    id.value = handle.id
    path.value = handle.path
    sources.value = handle.sources
    assets.value = handle.assets ?? {}
    for (const [hash, bytes] of Object.entries(assets.value)) registerAsset(hash, bytes)
    // Objects are replaced, never mutated: raw ones keep the deep watcher off every stroke point.
    handle.board.objects = handle.board.objects.map((object) => markRaw(object))
    for (const source of handle.board.sources) if (source.outline) markRaw(source.outline)
    board.value = handle.board
    loading = false
    currentPageIndex.value = 0
    selection.value = []
    activeLayers.value = {}
    history.clear()
    historyVersion.value += 1
    saveState.value = 'saved'
    saveError.value = null
    openError.value = null
    lastThumbnail = null
  }

  function reset(): void {
    autosave.cancel()
    loading = true
    id.value = null
    path.value = null
    board.value = null
    sources.value = {}
    assets.value = {}
    loading = false
    selection.value = []
    activeLayers.value = {}
    history.clear()
    historyVersion.value += 1
    saveState.value = 'saved'
    saveError.value = null
  }

  /** Thumbnail work still running, awaited on close so the start screen sees the new image. */
  let thumbnailTask: Promise<void> = Promise.resolve()

  /** Updates the recent list image when the first page changed. Never fails the caller. */
  function refreshThumbnail(): void {
    const filePath = path.value
    if (!board.value || !filePath) return
    const key = `${filePath}|${thumbnailKey(board.value)}`
    if (key === lastThumbnail) return
    lastThumbnail = key
    const data = snapshot(board.value)
    const files = sources.value
    thumbnailTask = thumbnailTask.then(async () => {
      try {
        const image = await renderThumbnail(data, files)
        if (image) await api().setRecentThumbnail(filePath, image)
      } catch (error) {
        // A thumbnail is a nicety: a PDF pdf.js cannot draw must not block opening or saving.
        console.warn('Could not render the notebook thumbnail', error)
      }
    })
  }

  // -------------------------------------------------------------------------------------------
  // Leaving the open notebook

  /** Asks the user about changes that cannot be saved silently; resolves false to keep them. */
  let askUnsaved: () => Promise<boolean> = async () => false
  /** A new, open or close command is running. */
  let leaving = false
  /** The window is closing, so there is no point in switching notebooks anymore. */
  let windowClosing = false

  /** Sets the dialog that asks about unsaved changes. Without one, they are always kept. */
  function setUnsavedPrompt(ask: () => Promise<boolean>): void {
    askUnsaved = ask
  }

  /** Saves what it can and asks about the rest. Resolves false if the notebook must stay. */
  async function canLeave(): Promise<boolean> {
    return (await flush().catch(() => false)) || askUnsaved()
  }

  async function confirmWindowClose(): Promise<boolean> {
    windowClosing = true
    windowClosing = await canLeave()
    return windowClosing
  }

  /** Runs `replace`, which drops the open notebook, unless the user keeps it. One at a time. */
  async function leaveFor(replace: () => Promise<boolean>): Promise<boolean> {
    if (leaving) return false
    leaving = true
    try {
      if (!(await canLeave()) || windowClosing) return false
      return await replace()
    } finally {
      leaving = false
    }
  }

  /** Starts a new notebook. Resolves false if the open one was kept. */
  function create(): Promise<boolean> {
    return leaveFor(async () => {
      await closeSession()
      load(await api().createNotebook())
      return true
    })
  }

  /**
   * Opens `filePath`, or asks for a file. Returns false if cancelled, failed (see `openError`) or
   * the open notebook was kept.
   */
  function open(filePath?: string): Promise<boolean> {
    // Asked before reading the file, so a pending save of the same file is not read stale.
    return leaveFor(async () => {
      const result = await api().openNotebook(filePath)
      if (!result) return false
      if (!result.ok) {
        openError.value = { code: result.error, path: result.path }
        return false
      }
      await closeSession()
      load(result.notebook)
      refreshThumbnail()
      return true
    })
  }

  /**
   * Saves the board. Shows the save dialog for a new notebook or with `saveAs`.
   * Resolves true once written, false if cancelled or failed (see `saveError`).
   */
  async function save(options: SaveNotebookOptions = {}): Promise<boolean> {
    if (!id.value || !board.value) return false
    autosave.cancel()
    const savedRevision = revision
    const before = saveState.value
    saveState.value = 'saving'
    const result = await api().saveNotebook(id.value, snapshot(board.value), options)
    if (!result) {
      saveState.value = before === 'saving' ? 'dirty' : before
      return false
    }
    if (!result.ok) {
      saveState.value = 'error'
      saveError.value = result.message
      return false
    }
    path.value = result.path
    saveError.value = null
    if (revision === savedRevision) {
      saveState.value = 'saved'
    } else {
      saveState.value = 'dirty'
      autosave.schedule()
    }
    refreshThumbnail()
    return true
  }

  async function closeSession(): Promise<void> {
    await thumbnailTask
    if (id.value) await api().closeNotebook(id.value)
    reset()
  }

  /**
   * Closes the notebook, saving pending changes first. Changes that cannot be saved silently are
   * asked about; resolves false if the notebook stays open.
   */
  async function close(): Promise<boolean> {
    if (!id.value) return true
    return leaveFor(async () => {
      await closeSession()
      return true
    })
  }

  // -------------------------------------------------------------------------------------------
  // Undo history

  function captureState(current: Board): BoardState {
    const raw = toRaw(current)
    // Raw items, so the same page compares equal whether it was read through a proxy or not.
    const items = <T extends object>(list: T[]): T[] => toRaw(list).map((item) => toRaw(item))
    return {
      pages: items(raw.pages),
      objects: items(raw.objects),
      sources: items(raw.sources),
      current: raw.pages[currentPageIndex.value]?.id ?? null,
      selection: selection.value.slice(),
    }
  }

  function restoreState(state: BoardState): void {
    const current = board.value
    if (!current) return
    current.pages = state.pages.slice()
    current.objects = state.objects.slice()
    current.sources = state.sources.slice()
    const index = state.current ? state.pages.findIndex((p) => p.id === state.current) : -1
    currentPageIndex.value = index >= 0 ? index : 0
    selection.value = state.selection.slice()
  }

  /**
   * Runs `mutate` on the board and records it for undo. Edits that change nothing (moving a page
   * onto itself) are not recorded. Undo also brings back the current page and the selection.
   */
  function record<T>(label: string, mutate: (current: Board) => T): T | undefined {
    const current = board.value
    if (!current) return undefined
    const before = captureState(current)
    const result = mutate(current)
    const after = captureState(current)
    const changed =
      !sameItems(before.pages, after.pages) ||
      !sameItems(before.objects, after.objects) ||
      !sameItems(before.sources, after.sources)
    if (changed) {
      history.push({ label, undo: () => restoreState(before), redo: () => restoreState(after) })
      historyVersion.value += 1
    }
    return result
  }

  function undo(): boolean {
    const done = history.undo() !== null
    historyVersion.value += 1
    return done
  }

  function redo(): boolean {
    const done = history.redo() !== null
    historyVersion.value += 1
    return done
  }

  // -------------------------------------------------------------------------------------------
  // Page operations

  /**
   * Pages a page command acts on: the selection when it includes the current page, else just
   * the current page (after scrolling away, the old selection is not what the user means).
   */
  function targetPageIds(): string[] {
    const pages = board.value?.pages ?? []
    const current = pages[currentPageIndex.value]
    if (!current) return []
    return selection.value.includes(current.id) ? selection.value.slice() : [current.id]
  }

  /** Selects `ids`, kept in page order. */
  function selectPages(ids: readonly string[]): void {
    const wanted = new Set(ids)
    selection.value = (board.value?.pages ?? []).filter((p) => wanted.has(p.id)).map((p) => p.id)
  }

  function focusPages(current: Board, ids: readonly string[]): void {
    const index = current.pages.findIndex((p) => ids.includes(p.id))
    if (index >= 0) currentPageIndex.value = index
    selectPages(ids)
  }

  /** Moves pages so they sit before the page now at `toIndex` (`pages.length` for the end). */
  function movePages(ids: readonly string[], toIndex: number): void {
    record('Move pages', (current) => {
      current.pages = pageOps.movePages(current.pages, ids, toIndex)
      focusPages(current, ids)
    })
  }

  /** Moves pages one step up (`-1`) or down (`1`). */
  function movePagesBy(ids: readonly string[], delta: 1 | -1): void {
    record('Move pages', (current) => {
      current.pages = pageOps.movePagesBy(current.pages, ids, delta)
      focusPages(current, ids)
    })
  }

  /** Copies pages (with their annotations) right after each original; the copies get selected. */
  function duplicatePages(ids: readonly string[]): void {
    record('Duplicate pages', (current) => {
      focusPages(current, pageOps.duplicatePages(current, ids))
      current.objects = current.objects.map((object) => markRaw(toRaw(object)))
    })
  }

  /** Removes pages and their annotations; the page after them becomes current. */
  function deletePages(ids: readonly string[]): void {
    record('Delete pages', (current) => {
      const first = pageOps.deletePages(current, ids)
      if (first < 0) return
      currentPageIndex.value = Math.min(first, Math.max(current.pages.length - 1, 0))
      selection.value = []
    })
  }

  /** Turns pages 90° clockwise (`90`) or counter-clockwise (`-90`); annotations turn with them. */
  function rotatePages(ids: readonly string[], delta: 90 | -90): void {
    record('Rotate pages', (current) => pageOps.rotatePages(current, ids, delta))
  }

  // -------------------------------------------------------------------------------------------
  // Page layers

  const pageById = (pageId: string): NotebookPage | undefined =>
    board.value?.pages.find((p) => p.id === pageId)

  /** The page's layer that is drawn on: the one picked, else the top one. */
  function activeLayer(pageId: string): PageLayer | null {
    const page = pageById(pageId)
    if (!page) return null
    const layers = pageLayers(page)
    return layers.find((l) => l.id === activeLayers.value[pageId]) ?? layers[layers.length - 1]!
  }

  /** Id of the active layer if it can be changed, `null` while it is hidden or locked. */
  function writableLayer(pageId: string): string | null {
    const layer = activeLayer(pageId)
    return layer && !layer.hidden && !layer.locked ? layer.id : null
  }

  function setActiveLayer(pageId: string, layerId: string): void {
    activeLayers.value = { ...activeLayers.value, [pageId]: layerId }
  }

  /** Makes the layer above (`1`) or below (`-1`) the active one active. */
  function stepLayer(pageId: string, delta: 1 | -1): void {
    const page = pageById(pageId)
    const active = activeLayer(pageId)
    if (!page || !active) return
    const layers = pageLayers(page)
    const next = layers[layers.findIndex((l) => l.id === active.id) + delta]
    if (next) setActiveLayer(pageId, next.id)
  }

  /** Replaces the layers of a page as one undo step. */
  function editLayers(
    label: string,
    pageId: string,
    change: (layers: PageLayer[]) => PageLayer[],
    also?: (current: Board, page: NotebookPage) => void,
  ): void {
    record(label, (current) => {
      const page = current.pages.find((p) => p.id === pageId)
      if (!page) return
      also?.(current, toRaw(page))
      const before = pageLayers(page).map((l) => ({ ...l }))
      const layers = change([...before])
      if (JSON.stringify(layers) === JSON.stringify(before)) return
      current.pages = current.pages.map((p) => (p.id === pageId ? { ...p, layers } : p))
    })
  }

  /** Adds an empty layer above the active one and makes it active. */
  function addLayer(pageId: string): void {
    const active = activeLayer(pageId)
    const page = pageById(pageId)
    if (!page || !active) return
    const id = nextLayerId(pageLayers(page))
    editLayers('Add layer', pageId, (layers) => {
      layers.splice(layers.findIndex((l) => l.id === active.id) + 1, 0, { id })
      return layers
    })
    setActiveLayer(pageId, id)
  }

  /** Names a layer; an empty name brings back "Layer n". */
  function renameLayer(pageId: string, layerId: string, name: string): void {
    editLayers('Rename layer', pageId, (layers) =>
      layers.map((layer) => {
        if (layer.id !== layerId) return layer
        const { name: _name, ...rest } = layer
        void _name
        return name.trim() ? { ...rest, name: name.trim() } : rest
      }),
    )
  }

  /** Moves a layer one step up (`1`) or down (`-1`). */
  function moveLayer(pageId: string, layerId: string, delta: 1 | -1): void {
    editLayers('Move layer', pageId, (layers) => {
      const from = layers.findIndex((l) => l.id === layerId)
      const to = from + delta
      if (from < 0 || to < 0 || to >= layers.length) return layers
      ;[layers[from], layers[to]] = [layers[to]!, layers[from]!]
      return layers
    })
  }

  function toggleLayer(pageId: string, layerId: string, flag: 'hidden' | 'locked'): void {
    editLayers(flag === 'hidden' ? 'Show or hide layer' : 'Lock layer', pageId, (layers) =>
      layers.map((layer) => {
        if (layer.id !== layerId) return layer
        const { [flag]: on, ...rest } = layer
        return on ? rest : { ...rest, [flag]: true }
      }),
    )
  }

  /** Removes a layer and what is on it. A page keeps at least one; a locked one stays. */
  function deleteLayer(pageId: string, layerId: string): void {
    const page = pageById(pageId)
    if (!page) return
    const layers = pageLayers(page)
    const index = layers.findIndex((l) => l.id === layerId)
    if (layers.length < 2 || index < 0 || layers[index]!.locked) return
    const wasActive = activeLayer(pageId)?.id === layerId
    editLayers(
      'Delete layer',
      pageId,
      (list) => list.filter((l) => l.id !== layerId),
      (current, before) => {
        current.objects = current.objects.filter(
          (o) => o.page !== pageId || !isOnLayer(before, o, layerId),
        )
      },
    )
    if (wasActive) setActiveLayer(pageId, layers[index === 0 ? 1 : index - 1]!.id)
  }

  /** `object` naming `layer`, or no layer for a page that only has the default one. */
  function onLayer<T extends NotebookObject>(object: T, layer: string | undefined): T {
    if (object.layer === layer) return object
    const { layer: _layer, ...rest } = object
    void _layer
    return (layer ? { ...rest, layer } : rest) as T
  }

  /** A new object goes on the active layer of its page; `null` if that cannot be changed. */
  function placed<T extends NotebookObject>(object: T): T | null {
    const page = pageById(object.page)
    const layer = page ? writableLayer(page.id) : null
    if (!page || !layer) return null
    return markRaw(onLayer(object, page.layers ? layer : undefined))
  }

  // -------------------------------------------------------------------------------------------
  // Ink

  /**
   * Adds a finished stroke. Its undo entry holds only the stroke (not a copy of the lists, like
   * `record`), since a session has thousands of them.
   */
  function addStroke(stroke: StrokeObject): void {
    const added = placed(stroke)
    if (!added) return
    const append = (): void => {
      if (board.value) board.value.objects = [...board.value.objects, added]
    }
    append()
    history.push({
      label: 'Draw',
      undo: () => {
        if (!board.value) return
        board.value.objects = board.value.objects.filter((o) => toRaw(o) !== added)
      },
      redo: append,
    })
    historyVersion.value += 1
  }

  /** Applies one eraser gesture: each stroke id gives way to what is left of it. */
  function eraseStrokes(replaced: ReadonlyMap<string, readonly StrokeObject[]>): void {
    editStrokes('Erase', replaced)
  }

  /**
   * Swaps strokes for what became of them (transformed, recolored or, with an empty list, deleted),
   * keeping the drawing order. One undo entry.
   */
  function editStrokes(
    label: string,
    replaced: ReadonlyMap<string, readonly NotebookObject[]>,
  ): void {
    if (replaced.size === 0) return
    record(label, (current) => {
      // A replacement built from scratch (an edited text) stays on the layer of what it replaces.
      const layers = new Map(
        current.objects.filter((o) => replaced.has(o.id)).map((o) => [o.id, o.layer]),
      )
      const next = new Map<string, readonly NotebookObject[]>()
      for (const [id, objects] of replaced) {
        next.set(
          id,
          objects.map((object) => markRaw(onLayer(object, object.layer ?? layers.get(id)))),
        )
      }
      current.objects = replaceStrokes(current.objects, next)
    })
  }

  /** Moves objects up or down in their layer (the order of the list is the drawing order). */
  function reorderLayers(ids: ReadonlySet<string>, move: LayerMove): void {
    record('Reorder layers', (current) => {
      current.objects = reorderObjects(current.objects, ids, move)
    })
  }

  /**
   * Adds several objects on top of the others, as one undo entry. They go on the active layer of
   * their page, and are left out if it is hidden or locked. Returns the ones added.
   */
  function addStrokes(label: string, objects: readonly NotebookObject[]): NotebookObject[] {
    const added = objects.flatMap((object) => placed(object) ?? [])
    if (added.length === 0) return added
    record(label, (current) => {
      current.objects = [...current.objects, ...added]
    })
    return added
  }

  const currentPage = (): NotebookPage | undefined => board.value?.pages[currentPageIndex.value]

  /** Makes sure the session of this notebook holds the picture with this hash. */
  async function ensureAsset(hash: string): Promise<boolean> {
    if (!id.value) return false
    if (assets.value[hash]) return true
    const bytes = assetBytes(hash)
    if (!bytes) return false
    const stored = await api().addNotebookAsset(id.value, bytes)
    if (stored !== hash) return false
    assets.value = { ...assets.value, [hash]: bytes }
    return true
  }

  /**
   * Puts pictures on a page (the current one by default), centered and shrunk to fit, as one undo
   * step. Bytes that are not a supported picture, or are too big, are skipped. Returns the new
   * objects (empty if none could be added) and how many inputs were skipped.
   */
  async function insertImages(
    files: readonly Uint8Array[],
    pageId?: string,
  ): Promise<{ added: ImageObject[]; skipped: number }> {
    const notebookId = id.value
    const page = board.value?.pages.find((p) => p.id === pageId) ?? currentPage()
    const size = page ? await pageSize(page) : null
    if (!notebookId || !page || !size) return { added: [], skipped: files.length }
    if (!writableLayer(page.id)) return { added: [], skipped: 0 }
    const added: ImageObject[] = []
    let skipped = 0
    for (const bytes of files) {
      const info = bytes.byteLength <= MAX_IMAGE_BYTES ? await inspectPicture(bytes) : null
      if (!info) {
        skipped += 1
        continue
      }
      const hash = await api().addNotebookAsset(notebookId, bytes)
      if (id.value !== notebookId) return { added: [], skipped: files.length }
      registerAsset(hash, bytes)
      assets.value = { ...assets.value, [hash]: bytes }
      // Several pictures at once step aside, so none hides another.
      const box = placeImage([info.width, info.height], size)
      const step = added.length * 16
      added.push({
        id: crypto.randomUUID(),
        type: 'image',
        page: page.id,
        asset: hash,
        mime: info.mime,
        x: Math.min(box.x + step, Math.max(size[0] - box.width, 0)),
        y: Math.min(box.y + step, Math.max(size[1] - box.height, 0)),
        width: box.width,
        height: box.height,
      })
    }
    if (added.length > 0) addStrokes('Insert image', added)
    return { added, skipped }
  }

  /** Unrotated size of a page in points, or `null` if it cannot be known. */
  async function pageSize(page: NotebookPage): Promise<PageSize | null> {
    if (page.type === 'blank') return [...page.size]
    const source = board.value?.sources.find((s) => s.id === page.source)
    const bytes = source ? sources.value[source.hash] : undefined
    if (!bytes) return null
    try {
      return await readPdfPageSize(bytes, page.sourcePage)
    } catch (error) {
      console.warn('Could not read the size of the page', error)
      return null
    }
  }

  /**
   * Copies the picked PDFs into the notebook and inserts the chosen pages. Returns the index of
   * the first new page, or `null` if nothing was added. A PDF that is already in the notebook
   * (same content) is stored once.
   */
  async function importPdfPages(
    imports: PdfImport[],
    position: InsertPosition,
  ): Promise<number | null> {
    if (!id.value || !board.value) return null
    const selections: PdfPageSelection[] = []
    const added: Record<string, Uint8Array> = {}
    for (const file of imports) {
      if (file.pages.length === 0) continue
      const hash = await api().addNotebookSource(id.value, file.bytes)
      added[hash] = file.bytes
      const { name, pageCount, pages, outline } = file
      selections.push({ hash, name, pageCount, pages, ...(outline ? { outline } : {}) })
    }
    if (!board.value) return null
    sources.value = { ...added, ...sources.value }
    return (
      record('Import pages', (current) => {
        const index = addPdfPages(current, selections, position, currentPageIndex.value)
        if (index !== null) currentPageIndex.value = index
        return index
      }) ?? null
    )
  }

  /** Records the outline read from a source's PDF. Not an edit: the next save writes it. */
  function setSourceOutline(hash: string, outline: OutlineEntry[]): void {
    const current = board.value
    const index = current?.sources.findIndex((s) => s.hash === hash) ?? -1
    if (!current || index < 0) return
    loading = true
    current.sources[index] = { ...toRaw(current.sources[index]!), outline: markRaw(outline) }
    loading = false
  }

  /** Options last used in the blank page dialog of this notebook (or the defaults). */
  const blankPageOptions = computed(() =>
    parseBlankOptions(board.value?.preferences[BLANK_PREFERENCE_KEY]),
  )

  /** Displayed size of the page a new page at `position` sits next to, or `null` if unknown. */
  async function neighborSize(position: InsertPosition, at: number): Promise<PageSize | null> {
    const current = board.value
    if (!current) return null
    const index = neighborIndex(current.pages.length, position, at)
    const page = index === null ? undefined : current.pages[index]
    if (!page) return null
    if (page.type === 'blank') return displayedSize(page)
    const source = current.sources.find((s) => s.id === page.source)
    const bytes = source ? sources.value[source.hash] : undefined
    if (!bytes) return null
    try {
      return displayedSize(page, await readPdfPageSize(bytes, page.sourcePage))
    } catch (error) {
      // An unreadable neighbor must not stop the new page: it falls back to A4.
      console.warn('Could not read the size of the neighboring page', error)
      return null
    }
  }

  /**
   * Adds one blank page, `position` relative to the page at `at` (default: the current one).
   * `remember` keeps `options` as what the notebook's dialog starts from.
   * Returns the index of the new page, or `null` if no notebook is open.
   */
  async function insertBlankPage(
    options: BlankPageOptions,
    position: InsertPosition,
    { at = currentPageIndex.value, remember = false, markdown = false } = {},
  ): Promise<number | null> {
    if (!board.value) return null
    // `at` is read before awaiting: the neighbor is the page the user is on right now.
    const size = await neighborSize(position, at)
    const current = board.value
    if (!current) return null
    const index = record('Add blank page', (b) => {
      const added = addBlankPage(b, options, position, at, size)
      if (markdown) {
        // A Markdown page is a blank page whose content is one block that fills it.
        const page = b.pages[added] as BlankPage
        b.objects = [
          ...b.objects,
          markRaw(newMarkdown(crypto.randomUUID(), page.id, 'page', pageBlockBox(page.size))),
        ]
      }
      currentPageIndex.value = added
      return added
    })
    if (remember) current.preferences[BLANK_PREFERENCE_KEY] = { ...options }
    return index ?? null
  }

  /**
   * Adds a blank page after the page at `at` (default: the current one) without the dialog: white
   * paper, default spacing, the neighbor's size and `template`, else the default one.
   */
  async function addBlankPageQuick(
    template: PageTemplate | 'markdown' = usePreferencesStore().blankTemplate,
    at?: number,
  ): Promise<number | null> {
    if (!board.value) return null
    const markdown = template === 'markdown'
    const options = { ...DEFAULT_BLANK_OPTIONS, template: markdown ? 'plain' : template }
    const position = board.value.pages.length > 0 ? 'after' : 'end'
    return insertBlankPage(options, position, { at, markdown })
  }

  /**
   * Writes pending changes now, without waiting for the autosave delay, and waits for any save
   * in progress (e.g. before the window closes). Resolves false if changes are left unsaved: a
   * never-saved notebook, or a save that failed.
   */
  async function flush(): Promise<boolean> {
    while (id.value && saveState.value !== 'saved') {
      // No path means there is nowhere to write to without asking the user.
      if (!path.value) return false
      // Saves are queued in the main process, so this one also outlasts an earlier one.
      if (!(await save())) return false
    }
    return true
  }

  /** Drops a pending autosave: the user chose to lose the unsaved changes. */
  function discardPending(): void {
    autosave.cancel()
  }

  function clearOpenError(): void {
    openError.value = null
  }

  return {
    id,
    path,
    board,
    sources,
    assets,
    saveState,
    saveError,
    openError,
    isOpen,
    name,
    currentPageIndex,
    selection,
    canUndo,
    canRedo,
    undo,
    redo,
    activeLayer,
    writableLayer,
    setActiveLayer,
    stepLayer,
    addLayer,
    renameLayer,
    moveLayer,
    toggleLayer,
    deleteLayer,
    targetPageIds,
    selectPages,
    movePages,
    movePagesBy,
    duplicatePages,
    deletePages,
    rotatePages,
    create,
    open,
    save,
    close,
    importPdfPages,
    setSourceOutline,
    insertImages,
    ensureAsset,
    addStroke,
    eraseStrokes,
    editStrokes,
    addStrokes,
    reorderLayers,
    pageSize,
    blankPageOptions,
    insertBlankPage,
    addBlankPageQuick,
    clearOpenError,
    flush,
    discardPending,
    setUnsavedPrompt,
    confirmWindowClose,
  }
})
