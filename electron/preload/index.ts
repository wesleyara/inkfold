import { contextBridge, ipcRenderer } from 'electron'
import type { IpcChannel, IpcInvokeMap, PdfBoardApi } from '@shared/ipc'

function invoke<C extends IpcChannel>(
  channel: C,
  ...args: IpcInvokeMap[C]['args']
): Promise<IpcInvokeMap[C]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokeMap[C]['result']>
}

const api: PdfBoardApi = {
  openFileDialog: (options) => invoke('dialog:open-file', options),
  saveFileDialog: (options) => invoke('dialog:save-file', options),
  readFile: (path) => invoke('file:read', path),
  writeFile: (path, data) => invoke('file:write', path, data),
  getLocaleInfo: () => invoke('settings:get-locale'),
  setLocale: (locale) => invoke('settings:set-locale', locale),
}

contextBridge.exposeInMainWorld('api', api)
