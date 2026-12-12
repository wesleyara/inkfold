/** Typed IPC contract shared by main, preload and renderer. */

import type { AppLocale } from './locales'
import type { Board, NotebookErrorCode } from './notebook'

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

/** Invoke channels: renderer -> main, with a response. */
export interface IpcInvokeMap {
  'dialog:open-file': { args: [options?: OpenFileOptions]; result: string | null }
  'dialog:save-file': { args: [options?: SaveFileOptions]; result: string | null }
  'file:read': { args: [path: string]; result: Uint8Array }
  'file:write': { args: [path: string, data: Uint8Array]; result: void }
  'settings:get-locale': { args: []; result: LocaleInfo }
  'settings:set-locale': { args: [locale: AppLocale | null]; result: void }
  'notebook:create': { args: []; result: NotebookHandle }
  /** Without a path, shows the open dialog; `null` when the user cancels it. */
  'notebook:open': { args: [path?: string]; result: OpenNotebookResult | null }
  /** Shows the save dialog when needed; `null` when the user cancels it. */
  'notebook:save': {
    args: [id: string, board: Board, options?: SaveNotebookOptions]
    result: SaveNotebookResult | null
  }
  'notebook:close': { args: [id: string]; result: void }
  'recents:list': { args: []; result: RecentNotebook[] }
  'recents:remove': { args: [path: string]; result: void }
  'recents:set-thumbnail': { args: [path: string, dataUrl: string]; result: void }
}

export type IpcChannel = keyof IpcInvokeMap

export const IPC_CHANNELS = [
  'dialog:open-file',
  'dialog:save-file',
  'file:read',
  'file:write',
  'settings:get-locale',
  'settings:set-locale',
  'notebook:create',
  'notebook:open',
  'notebook:save',
  'notebook:close',
  'recents:list',
  'recents:remove',
  'recents:set-thumbnail',
] as const satisfies readonly IpcChannel[]

/** API exposed to the renderer as `window.api` via contextBridge. */
export interface InkfoldApi {
  openFileDialog(options?: OpenFileOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileOptions): Promise<string | null>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array): Promise<void>
  getLocaleInfo(): Promise<LocaleInfo>
  setLocale(locale: AppLocale | null): Promise<void>
  createNotebook(): Promise<NotebookHandle>
  openNotebook(path?: string): Promise<OpenNotebookResult | null>
  saveNotebook(
    id: string,
    board: Board,
    options?: SaveNotebookOptions,
  ): Promise<SaveNotebookResult | null>
  closeNotebook(id: string): Promise<void>
  listRecents(): Promise<RecentNotebook[]>
  removeRecent(path: string): Promise<void>
  setRecentThumbnail(path: string, dataUrl: string): Promise<void>
}
