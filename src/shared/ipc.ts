/** Typed IPC contract shared by main, preload and renderer. */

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
}

export type IpcChannel = keyof IpcInvokeMap

export const IPC_CHANNELS = [
  'dialog:open-file',
  'dialog:save-file',
  'file:read',
  'file:write',
] as const satisfies readonly IpcChannel[]

/** API exposed to the renderer as `window.api` via contextBridge. */
export interface PdfBoardApi {
  openFileDialog(options?: OpenFileOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileOptions): Promise<string | null>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array): Promise<void>
}
