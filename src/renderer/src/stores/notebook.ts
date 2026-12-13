/**
 * The open notebook: its board (edited by the UI), save state and autosave.
 *
 * Source PDFs and the file path live in the main process; this store keeps a copy of the PDF
 * bytes for rendering and sends only the board when saving.
 */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import type { InkfoldApi, NotebookHandle, SaveNotebookOptions } from '@shared/ipc'
import { notebookName, type Board, type NotebookErrorCode } from '@shared/notebook'
import type { PageSize, PageTemplate } from '@shared/page-template'
import {
  addBlankPage,
  BLANK_PREFERENCE_KEY,
  displayedSize,
  neighborIndex,
  parseBlankOptions,
  type BlankPageOptions,
} from '@/lib/blank-pages'
import { createDebounced } from '@/lib/debounce'
import { addPdfPages, type InsertPosition, type PdfPageSelection } from '@/lib/import-pages'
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
>

const api = (): NotebookApi => window.api

/** JSON copy: drops Vue proxies so the board can cross the IPC boundary. */
const snapshot = (board: Board): Board => JSON.parse(JSON.stringify(board)) as Board

/** A PDF picked in the import dialog, with the pages to add (1-based, in insertion order). */
export interface PdfImport {
  name: string
  bytes: Uint8Array
  pageCount: number
  pages: number[]
}

export const useNotebookStore = defineStore('notebook', () => {
  const id = ref<string | null>(null)
  const path = ref<string | null>(null)
  const board = ref<Board | null>(null)
  const sources = shallowRef<Record<string, Uint8Array>>({})
  const saveState = ref<SaveState>('saved')
  const saveError = ref<string | null>(null)
  const openError = ref<OpenError | null>(null)
  /** Index of the page the user is on; imports go before or after it. */
  const currentPageIndex = ref(0)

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
    board.value = handle.board
    loading = false
    currentPageIndex.value = 0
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
    loading = false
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

  async function create(): Promise<void> {
    await closeSession()
    load(await api().createNotebook())
  }

  /** Opens `filePath`, or asks for a file. Returns false if cancelled or failed (see `openError`). */
  async function open(filePath?: string): Promise<boolean> {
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
   * Closes the notebook, saving pending changes first. A never-saved notebook with changes asks
   * where to save it; if that is cancelled (or the save fails) it stays open and this returns false.
   */
  async function close(options: SaveNotebookOptions = {}): Promise<boolean> {
    if (!id.value) return true
    if (saveState.value !== 'saved' && !(await save(options))) return false
    await closeSession()
    return true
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
      selections.push({ hash, name: file.name, pageCount: file.pageCount, pages: file.pages })
    }
    if (!board.value) return null
    sources.value = { ...added, ...sources.value }
    const index = addPdfPages(board.value, selections, position, currentPageIndex.value)
    if (index !== null) currentPageIndex.value = index
    return index
  }

  /** Options last used to add a blank page in this notebook (or the defaults). */
  const blankPageOptions = computed(() =>
    parseBlankOptions(board.value?.preferences[BLANK_PREFERENCE_KEY]),
  )

  /** Displayed size of the page a new page at `position` sits next to, or `null` if unknown. */
  async function neighborSize(position: InsertPosition): Promise<PageSize | null> {
    const current = board.value
    if (!current) return null
    const index = neighborIndex(current.pages.length, position, currentPageIndex.value)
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
   * Adds one blank page with a template and remembers `options` as the notebook's defaults.
   * Returns the index of the new page, or `null` if no notebook is open.
   */
  async function insertBlankPage(
    options: BlankPageOptions,
    position: InsertPosition,
  ): Promise<number | null> {
    if (!board.value) return null
    // Read before awaiting: the neighbor is the page the user is on right now.
    const at = currentPageIndex.value
    const size = await neighborSize(position)
    const current = board.value
    if (!current) return null
    const index = addBlankPage(current, options, position, at, size)
    current.preferences[BLANK_PREFERENCE_KEY] = { ...options }
    currentPageIndex.value = index
    return index
  }

  /**
   * Adds a blank page after the current one using the notebook's last options; `template`
   * overrides the template. This is what the shortcut and the quick menu items do.
   */
  async function addBlankPageQuick(template?: PageTemplate): Promise<number | null> {
    if (!board.value) return null
    const options = { ...blankPageOptions.value, ...(template ? { template } : {}) }
    return insertBlankPage(options, board.value.pages.length > 0 ? 'after' : 'end')
  }

  function clearOpenError(): void {
    openError.value = null
  }

  return {
    id,
    path,
    board,
    sources,
    saveState,
    saveError,
    openError,
    isOpen,
    name,
    currentPageIndex,
    create,
    open,
    save,
    close,
    importPdfPages,
    blankPageOptions,
    insertBlankPage,
    addBlankPageQuick,
    clearOpenError,
    /** Writes pending autosave changes now (e.g. before the window closes). */
    flush: () => autosave.flush(),
  }
})
