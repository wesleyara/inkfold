/** Typed IPC contract shared by main, preload and renderer. */

import type { AppLocale } from './locales'
import type { Board, NotebookErrorCode } from './notebook'
import type { Preferences } from './preferences'

export interface LocaleInfo {
  /** OS locale as reported by Electron's `app.getLocale()`. */
  system: string
  /** Language picked by the user, or `null` to follow the system. */
  preferred: AppLocale | null
}

export interface OpenFileOptions {
  title?: string
  filters?: { name: string; extensions: string[] }[]
}

export interface SaveFileOptions {
  title?: string
  defaultPath?: string
  filters?: { name: string; extensions: string[] }[]
}

/** A notebook opened (or created) in the main process, which keeps its source PDFs. */
export interface NotebookHandle {
  /** Session id: pass it back to save or close this notebook. */
  id: string
  /** File on disk, or `null` for a new notebook that was never saved. */
  path: string | null
  board: Board
  /** Source PDF bytes keyed by SHA-256 hash. */
  sources: Record<string, Uint8Array>
  /** Picture bytes keyed by SHA-256 hash (only the ones the board's images use). */
  assets: Record<string, Uint8Array>
}

export type OpenNotebookResult =
  { ok: true; notebook: NotebookHandle } | { ok: false; error: NotebookErrorCode; path: string }

export interface SaveNotebookOptions {
  /** Always ask for a new location, even if the notebook already has one. */
  saveAs?: boolean
  /** File name suggested in the save dialog for a never-saved notebook (translated). */
  defaultName?: string
}

export type SaveNotebookResult = { ok: true; path: string } | { ok: false; message: string }

export interface RecentNotebook {
  path: string
  name: string
  /** ISO date of the last time it was opened or saved. */
  lastOpenedAt: string
  /** Data URL of a small image of the first page, if one was made. */
  thumbnail: string | null
  /** False when the file was moved or deleted since. */
  exists: boolean
}

/** Outcome of renaming, duplicating or trashing a notebook file; `path` is the resulting file. */
export type NotebookFileResult =
  | { ok: true; path: string }
  | { ok: false; error: 'exists' | 'invalid' | 'not-found' | 'failed'; message?: string }

/**
 * Answer to a close request: `wait` acknowledges it (the renderer is alive and is saving or asking
 * the user), `close` lets the window close, `cancel` keeps it open.
 */
export type CloseReply = 'wait' | 'close' | 'cancel'

/** Event channels: main -> renderer, no response. */
export interface IpcEventMap {
  /** The window is closing or the app is quitting; answer with `app:close-reply`. */
  'app:before-close': { args: [requestId: number] }
  /** The system asked to open a notebook; get it with `app:take-open-request`. */
  'app:open-requested': { args: [] }
}

export type IpcEventChannel = keyof IpcEventMap

/** Invoke channels: renderer -> main, with a response. */
export interface IpcInvokeMap {
  'app:close-reply': { args: [requestId: number, reply: CloseReply]; result: void }
  /** The notebook the system asked to open (double click), once; `null` when there is none. */
  'app:take-open-request': { args: []; result: string | null }
  'dialog:open-file': { args: [options?: OpenFileOptions]; result: string | null }
  'dialog:save-file': { args: [options?: SaveFileOptions]; result: string | null }
  /** Lets the user pick one or more PDFs; an empty list when cancelled. */
  'dialog:open-pdfs': { args: []; result: string[] }
  /** Lets the user pick one or more pictures; an empty list when cancelled. */
  'dialog:open-images': { args: []; result: string[] }
  /**
   * The pictures on the system clipboard: the image itself, or the picture files copied in a file
   * manager. Empty when there is none.
   */
  'clipboard:read-images': { args: []; result: Uint8Array[] }
  /** Empties the system clipboard (an in-app copy replaces what was there). */
  'clipboard:clear': { args: []; result: void }
  /** Opens a web page or mail address in the system's app; rejects any other scheme. */
  'shell:open-external': { args: [url: string]; result: void }
  'file:read': { args: [path: string]; result: Uint8Array }
  'file:write': { args: [path: string, data: Uint8Array]; result: void }
  'settings:get-locale': { args: []; result: LocaleInfo }
  'settings:set-locale': { args: [locale: AppLocale | null]; result: void }
  'settings:get-preferences': { args: []; result: Preferences }
  'settings:set-preferences': { args: [preferences: Preferences]; result: void }
  'notebook:create': { args: []; result: NotebookHandle }
  /** Without a path, shows the open dialog; `null` when the user cancels it. */
  'notebook:open': { args: [path?: string]; result: OpenNotebookResult | null }
  /** Shows the save dialog when needed; `null` when the user cancels it. */
  'notebook:save': {
    args: [id: string, board: Board, options?: SaveNotebookOptions]
    result: SaveNotebookResult | null
  }
  'notebook:close': { args: [id: string]; result: void }
  /** Copies PDF bytes into an open notebook (dedup by hash) and returns their SHA-256 hash. */
  'notebook:add-source': { args: [id: string, bytes: Uint8Array]; result: string }
  /** Copies picture bytes into an open notebook (dedup by hash) and returns their SHA-256 hash. */
  'notebook:add-asset': { args: [id: string, bytes: Uint8Array]; result: string }
  'recents:list': { args: []; result: RecentNotebook[] }
  'recents:remove': { args: [path: string]; result: void }
  'recents:set-thumbnail': { args: [path: string, dataUrl: string]; result: void }
  /** Shows the file in the system's file manager. */
  'recents:reveal': { args: [path: string]; result: void }
  'recents:copy-path': { args: [path: string]; result: void }
  /** Renames the file of a recent notebook (never over another one). */
  'notebook:rename': { args: [path: string, name: string]; result: NotebookFileResult }
  'notebook:duplicate': { args: [path: string, copyName: string]; result: NotebookFileResult }
  /** Moves the file of a recent notebook to the system trash. */
  'notebook:trash': { args: [path: string]; result: NotebookFileResult }
}

export type IpcChannel = keyof IpcInvokeMap

export const IPC_CHANNELS = [
  'app:close-reply',
  'app:take-open-request',
  'dialog:open-file',
  'dialog:save-file',
  'dialog:open-pdfs',
  'dialog:open-images',
  'clipboard:read-images',
  'clipboard:clear',
  'shell:open-external',
  'file:read',
  'file:write',
  'settings:get-locale',
  'settings:set-locale',
  'settings:get-preferences',
  'settings:set-preferences',
  'notebook:create',
  'notebook:open',
  'notebook:save',
  'notebook:close',
  'notebook:add-source',
  'notebook:add-asset',
  'recents:list',
  'recents:remove',
  'recents:set-thumbnail',
  'recents:reveal',
  'recents:copy-path',
  'notebook:rename',
  'notebook:duplicate',
  'notebook:trash',
] as const satisfies readonly IpcChannel[]

/** API exposed to the renderer as `window.api` via contextBridge. */
export interface InkfoldApi {
  /** Calls `handler` when the window wants to close; returns a function that unsubscribes. */
  onBeforeClose(handler: (requestId: number) => void): () => void
  replyClose(requestId: number, reply: CloseReply): Promise<void>
  /** Calls `handler` when there is a notebook to take; returns a function that unsubscribes. */
  onOpenRequested(handler: () => void): () => void
  takeOpenRequest(): Promise<string | null>
  openFileDialog(options?: OpenFileOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileOptions): Promise<string | null>
  openPdfsDialog(): Promise<string[]>
  openImagesDialog(): Promise<string[]>
  readClipboardImages(): Promise<Uint8Array[]>
  clearClipboard(): Promise<void>
  openExternal(url: string): Promise<void>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array): Promise<void>
  getLocaleInfo(): Promise<LocaleInfo>
  setLocale(locale: AppLocale | null): Promise<void>
  getPreferences(): Promise<Preferences>
  setPreferences(preferences: Preferences): Promise<void>
  createNotebook(): Promise<NotebookHandle>
  openNotebook(path?: string): Promise<OpenNotebookResult | null>
  saveNotebook(
    id: string,
    board: Board,
    options?: SaveNotebookOptions,
  ): Promise<SaveNotebookResult | null>
  closeNotebook(id: string): Promise<void>
  addNotebookSource(id: string, bytes: Uint8Array): Promise<string>
  addNotebookAsset(id: string, bytes: Uint8Array): Promise<string>
  listRecents(): Promise<RecentNotebook[]>
  removeRecent(path: string): Promise<void>
  setRecentThumbnail(path: string, dataUrl: string): Promise<void>
  revealRecent(path: string): Promise<void>
  copyRecentPath(path: string): Promise<void>
  renameNotebook(path: string, name: string): Promise<NotebookFileResult>
  duplicateNotebook(path: string, copyName: string): Promise<NotebookFileResult>
  trashNotebook(path: string): Promise<NotebookFileResult>
}
