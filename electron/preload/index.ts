import { contextBridge, ipcRenderer } from 'electron'
import type {
  InkfoldApi,
  IpcChannel,
  IpcEventChannel,
  IpcEventMap,
  IpcInvokeMap,
} from '@shared/ipc'

function invoke<C extends IpcChannel>(
  channel: C,
  ...args: IpcInvokeMap[C]['args']
): Promise<IpcInvokeMap[C]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokeMap[C]['result']>
}

/** Subscribes to a main -> renderer event without exposing Electron's event object. */
function on<C extends IpcEventChannel>(
  channel: C,
  handler: (...args: IpcEventMap[C]['args']) => void,
): () => void {
  const listener = (_event: unknown, ...args: unknown[]): void =>
    handler(...(args as IpcEventMap[C]['args']))
  ipcRenderer.on(channel, listener)
  return () => void ipcRenderer.removeListener(channel, listener)
}

const api: InkfoldApi = {
  onBeforeClose: (handler) => on('app:before-close', handler),
  replyClose: (requestId, reply) => invoke('app:close-reply', requestId, reply),
  onOpenRequested: (handler) => on('app:open-requested', handler),
  takeOpenRequest: () => invoke('app:take-open-request'),
  openFileDialog: (options) => invoke('dialog:open-file', options),
  saveFileDialog: (options) => invoke('dialog:save-file', options),
  openPdfsDialog: () => invoke('dialog:open-pdfs'),
  readClipboardImages: () => invoke('clipboard:read-images'),
  clearClipboard: () => invoke('clipboard:clear'),
  openExternal: (url) => invoke('shell:open-external', url),
  openImagesDialog: () => invoke('dialog:open-images'),
  readFile: (path) => invoke('file:read', path),
  writeFile: (path, data) => invoke('file:write', path, data),
  getLocaleInfo: () => invoke('settings:get-locale'),
  setLocale: (locale) => invoke('settings:set-locale', locale),
  getPreferences: () => invoke('settings:get-preferences'),
  setPreferences: (preferences) => invoke('settings:set-preferences', preferences),
  createNotebook: () => invoke('notebook:create'),
  openNotebook: (path) => invoke('notebook:open', path),
  saveNotebook: (id, board, options) => invoke('notebook:save', id, board, options),
  closeNotebook: (id) => invoke('notebook:close', id),
  addNotebookSource: (id, bytes) => invoke('notebook:add-source', id, bytes),
  addNotebookAsset: (id, bytes) => invoke('notebook:add-asset', id, bytes),
  listRecents: () => invoke('recents:list'),
  removeRecent: (path) => invoke('recents:remove', path),
  setRecentThumbnail: (path, dataUrl) => invoke('recents:set-thumbnail', path, dataUrl),
  revealRecent: (path) => invoke('recents:reveal', path),
  copyRecentPath: (path) => invoke('recents:copy-path', path),
  renameNotebook: (path, name) => invoke('notebook:rename', path, name),
  duplicateNotebook: (path, copyName) => invoke('notebook:duplicate', path, copyName),
  trashNotebook: (path) => invoke('notebook:trash', path),
}

contextBridge.exposeInMainWorld('api', api)
