/** Typed IPC contract shared by main, preload and renderer. */

import type { AppLocale } from './locales'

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

/** Invoke channels: renderer -> main, with a response. */
export interface IpcInvokeMap {
  'dialog:open-file': { args: [options?: OpenFileOptions]; result: string | null }
  'dialog:save-file': { args: [options?: SaveFileOptions]; result: string | null }
  'file:read': { args: [path: string]; result: Uint8Array }
  'file:write': { args: [path: string, data: Uint8Array]; result: void }
  'settings:get-locale': { args: []; result: LocaleInfo }
  'settings:set-locale': { args: [locale: AppLocale | null]; result: void }
}

export type IpcChannel = keyof IpcInvokeMap

export const IPC_CHANNELS = [
  'dialog:open-file',
  'dialog:save-file',
  'file:read',
  'file:write',
  'settings:get-locale',
  'settings:set-locale',
] as const satisfies readonly IpcChannel[]

/** API exposed to the renderer as `window.api` via contextBridge. */
export interface PdfBoardApi {
  openFileDialog(options?: OpenFileOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileOptions): Promise<string | null>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array): Promise<void>
  getLocaleInfo(): Promise<LocaleInfo>
  setLocale(locale: AppLocale | null): Promise<void>
}
