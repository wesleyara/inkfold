import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import type { IpcChannel, IpcInvokeMap } from '@shared/ipc'
import { isAppLocale } from '@shared/locales'
import { createSettingsStore } from './settings'

type Handler<C extends IpcChannel> = (
  ...args: IpcInvokeMap[C]['args']
) => Promise<IpcInvokeMap[C]['result']> | IpcInvokeMap[C]['result']

function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.handle(channel, (_event, ...args) => handler(...(args as IpcInvokeMap[C]['args'])))
}

export function registerIpcHandlers(): void {
  const settings = createSettingsStore(join(app.getPath('userData'), 'settings.json'))

  const parent = (): BrowserWindow | undefined => BrowserWindow.getFocusedWindow() ?? undefined

  handle('dialog:open-file', async (options) => {
    const win = parent()
    const params = { ...options, properties: ['openFile' as const] }
    const result = win
      ? await dialog.showOpenDialog(win, params)
      : await dialog.showOpenDialog(params)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  handle('dialog:save-file', async (options) => {
    const win = parent()
    const result = win
      ? await dialog.showSaveDialog(win, options ?? {})
      : await dialog.showSaveDialog(options ?? {})
    return result.canceled ? null : (result.filePath ?? null)
  })

  handle('file:read', async (path) => new Uint8Array(await readFile(path)))
  handle('file:write', async (path, data) => {
    await writeFile(path, data)
  })

  handle('settings:get-locale', async () => ({
    system: app.getLocale(),
    preferred: (await settings.get()).locale,
  }))
  handle('settings:set-locale', async (locale) => {
    if (locale !== null && !isAppLocale(locale)) throw new Error(`Unsupported locale: ${locale}`)
    await settings.update({ locale })
  })
}
