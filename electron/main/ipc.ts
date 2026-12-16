import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { CloseReply, IpcChannel, IpcInvokeMap } from '@shared/ipc'
import { MAX_IMAGE_BYTES } from '@shared/image'
import { externalUrl } from '@shared/links'
import { isAppLocale } from '@shared/locales'
import { picturePaths, pathsFromUris } from './clipboard-files'
import { NOTEBOOK_EXTENSION } from '@shared/notebook'
import { sanitizePreferences } from '@shared/preferences'
import { writeFileAtomic } from './atomic-write'
import { createRecentActions } from './recent-actions'
import { createNotebookService } from './notebook-service'
import { createRecentsStore } from './recents'
import { createSettingsStore } from './settings'

type Handler<C extends IpcChannel> = (
  ...args: IpcInvokeMap[C]['args']
) => Promise<IpcInvokeMap[C]['result']> | IpcInvokeMap[C]['result']

function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.handle(channel, (_event, ...args) => handler(...(args as IpcInvokeMap[C]['args'])))
}

export interface IpcHandlerDeps {
  onCloseReply: (requestId: number, reply: CloseReply) => void
  takeOpenRequest: () => string | null
}

export function registerIpcHandlers({ onCloseReply, takeOpenRequest }: IpcHandlerDeps): void {
  handle('app:close-reply', (requestId, reply) => onCloseReply(requestId, reply))
  handle('app:take-open-request', () => takeOpenRequest())

  const settings = createSettingsStore(join(app.getPath('userData'), 'settings.json'))

  const recents = createRecentsStore(join(app.getPath('userData'), 'recents.json'))
  const notebooks = createNotebookService({ onUsed: (path) => recents.touch(path) })

  const parent = (): BrowserWindow | undefined => BrowserWindow.getFocusedWindow() ?? undefined
  const notebookFilters = [{ name: 'Inkfold notebook', extensions: [NOTEBOOK_EXTENSION] }]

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

  handle('dialog:open-pdfs', async () => {
    const win = parent()
    const params = {
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile' as const, 'multiSelections' as const],
    }
    const result = win
      ? await dialog.showOpenDialog(win, params)
      : await dialog.showOpenDialog(params)
    return result.canceled ? [] : result.filePaths
  })

  handle('dialog:open-images', async () => {
    const win = parent()
    const params = {
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }],
      properties: ['openFile' as const, 'multiSelections' as const],
    }
    const result = win
      ? await dialog.showOpenDialog(win, params)
      : await dialog.showOpenDialog(params)
    return result.canceled ? [] : result.filePaths
  })

  handle('clipboard:read-images', async () => {
    const items = await clipboard.read()
    // Pixels first: a picture copied in a browser or an editor.
    for (const item of items) {
      const type = item.types.find((t) => /^image\/(png|jpeg|webp|svg\+xml)$/.test(t))
      if (type) return [new Uint8Array(await ((await item.getType(type)) as Blob).arrayBuffer())]
    }
    // Then files copied in a file manager, which arrive as paths.
    const uris: string[] = []
    for (const item of items) {
      for (const type of item.types) {
        const gnome = type.includes('x-special/gnome-copied-files')
        if (type !== 'text/uri-list' && !gnome) continue
        uris.push(await ((await item.getType(type)) as Blob).text())
      }
    }
    const pictures: Uint8Array[] = []
    for (const path of picturePaths(uris.flatMap(pathsFromUris))) {
      try {
        if ((await stat(path)).size > MAX_IMAGE_BYTES) continue
        pictures.push(new Uint8Array(await readFile(path)))
      } catch {
        // A file that went away since it was copied is skipped.
      }
    }
    return pictures
  })
  handle('clipboard:clear', () => clipboard.clear())

  handle('shell:open-external', async (url) => {
    // Checked here too: the renderer is not trusted with what the system opens.
    const allowed = externalUrl(url)
    if (!allowed) throw new Error('Unsupported link')
    await shell.openExternal(allowed)
  })

  handle('file:read', async (path) => new Uint8Array(await readFile(path)))
  handle('file:write', async (path, data) => {
    await writeFileAtomic(path, data)
  })

  handle('settings:get-locale', async () => ({
    system: app.getLocale(),
    preferred: (await settings.get()).locale,
  }))
  handle('settings:set-locale', async (locale) => {
    if (locale !== null && !isAppLocale(locale)) throw new Error(`Unsupported locale: ${locale}`)
    await settings.update({ locale })
  })

  handle('settings:get-preferences', async () => (await settings.get()).preferences)
  handle('settings:set-preferences', async (preferences) => {
    await settings.update({ preferences: sanitizePreferences(preferences) })
  })

  handle('notebook:create', () => notebooks.create())

  handle('notebook:open', async (path) => {
    let target = path
    if (!target) {
      const win = parent()
      const params = { filters: notebookFilters, properties: ['openFile' as const] }
      const result = win
        ? await dialog.showOpenDialog(win, params)
        : await dialog.showOpenDialog(params)
      target = result.canceled ? undefined : result.filePaths[0]
    }
    return target ? notebooks.open(target) : null
  })

  handle('notebook:save', async (id, board, options) => {
    let target = options?.saveAs ? null : notebooks.pathOf(id)
    if (!target) {
      const current = notebooks.pathOf(id)
      const win = parent()
      const params = {
        filters: notebookFilters,
        defaultPath: current ?? `${options?.defaultName ?? 'Untitled'}.${NOTEBOOK_EXTENSION}`,
      }
      const result = win
        ? await dialog.showSaveDialog(win, params)
        : await dialog.showSaveDialog(params)
      if (result.canceled || !result.filePath) return null
      target = withExtension(result.filePath)
    }
    return notebooks.save(id, board, target)
  })

  handle('notebook:close', (id) => notebooks.close(id))
  handle('notebook:add-source', (id, bytes) => notebooks.addSource(id, bytes))
  handle('notebook:add-asset', (id, bytes) => notebooks.addAsset(id, bytes))

  handle('recents:list', () => recents.list())
  handle('recents:remove', (path) => recents.remove(path))
  handle('recents:set-thumbnail', (path, dataUrl) => recents.setThumbnail(path, dataUrl))

  const actions = createRecentActions({
    recents,
    notebooks,
    trash: (path) => shell.trashItem(path),
    reveal: (path) => shell.showItemInFolder(path),
    copy: (text) => clipboard.writeText(text),
  })
  handle('recents:reveal', (path) => actions.reveal(path))
  handle('recents:copy-path', (path) => actions.copyPath(path))
  handle('notebook:rename', (path, name) => actions.rename(path, name))
  handle('notebook:duplicate', (path, copyName) => actions.duplicate(path, copyName))
  handle('notebook:trash', (path) => actions.trash(path))
}

/** Linux save dialogs do not add the extension from the filter. */
function withExtension(path: string): string {
  return path.toLowerCase().endsWith(`.${NOTEBOOK_EXTENSION}`)
    ? path
    : `${path}.${NOTEBOOK_EXTENSION}`
}
