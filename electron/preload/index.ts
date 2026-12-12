import { contextBridge, ipcRenderer } from 'electron'
import type { IpcChannel, IpcInvokeMap, InkfoldApi } from '@shared/ipc'

function invoke<C extends IpcChannel>(
  channel: C,
  ...args: IpcInvokeMap[C]['args']
): Promise<IpcInvokeMap[C]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokeMap[C]['result']>
}

const api: InkfoldApi = {
  openFileDialog: (options) => invoke('dialog:open-file', options),
  saveFileDialog: (options) => invoke('dialog:save-file', options),
  openPdfsDialog: () => invoke('dialog:open-pdfs'),
  readFile: (path) => invoke('file:read', path),
  writeFile: (path, data) => invoke('file:write', path, data),
  getLocaleInfo: () => invoke('settings:get-locale'),
  setLocale: (locale) => invoke('settings:set-locale', locale),
  createNotebook: () => invoke('notebook:create'),
  openNotebook: (path) => invoke('notebook:open', path),
  saveNotebook: (id, board, options) => invoke('notebook:save', id, board, options),
  closeNotebook: (id) => invoke('notebook:close', id),
  addNotebookSource: (id, bytes) => invoke('notebook:add-source', id, bytes),
  listRecents: () => invoke('recents:list'),
  removeRecent: (path) => invoke('recents:remove', path),
  setRecentThumbnail: (path, dataUrl) => invoke('recents:set-thumbnail', path, dataUrl),
}

contextBridge.exposeInMainWorld('api', api)
