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
import { createDebounced } from '@/lib/debounce'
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
  'createNotebook' | 'openNotebook' | 'saveNotebook' | 'closeNotebook' | 'setRecentThumbnail'
>

const api = (): NotebookApi => window.api

/** JSON copy: drops Vue proxies so the board can cross the IPC boundary. */
const snapshot = (board: Board): Board => JSON.parse(JSON.stringify(board)) as Board

export const useNotebookStore = defineStore('notebook', () => {
  const id = ref<string | null>(null)
  const path = ref<string | null>(null)
  const board = ref<Board | null>(null)
  const sources = shallowRef<Record<string, Uint8Array>>({})
  const saveState = ref<SaveState>('saved')
  const saveError = ref<string | null>(null)
  const openError = ref<OpenError | null>(null)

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
    create,
    open,
    save,
    close,
    clearOpenError,
    /** Writes pending autosave changes now (e.g. before the window closes). */
    flush: () => autosave.flush(),
  }
})
