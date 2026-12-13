import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import type { IpcEventChannel } from '@shared/ipc'
import { createCloseGuard, type CloseGuard } from './close-guard'
import { registerIpcHandlers } from './ipc'

/** The icon lives next to the app (extraResources) once packaged, and in the repo's resources/ folder in dev. */
function appIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../resources/icon.png')
}

/** The app is quitting (not just closing a window), so quit again once the window allows it. */
let quitting = false
let closeGuard: CloseGuard | null = null

/** Holds the window open until the renderer has saved, or the user decided what to do. */
function guardClose(win: BrowserWindow): void {
  const channel: IpcEventChannel = 'app:before-close'
  const guard = createCloseGuard({
    ask: (requestId) => {
      // A crashed renderer cannot answer; the timeout closes the window.
      if (!win.webContents.isCrashed()) win.webContents.send(channel, requestId)
    },
    // Deferred so the reply that led here is delivered first. `destroy` skips `close`, and does
    // not wait for a renderer that may be hung.
    close: () =>
      setImmediate(() => {
        win.destroy()
        if (quitting) app.quit()
      }),
    cancel: () => {
      quitting = false
    },
  })
  closeGuard = guard
  win.on('close', (event) => {
    event.preventDefault()
    guard.request()
  })
  win.on('closed', () => guard.dispose())
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    // Window and taskbar icon on Windows/Linux; macOS takes the bundle icon.
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.once('ready-to-show', () => win.show())
  guardClose(win)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(() => {
  registerIpcHandlers({
    onCloseReply: (requestId, reply) => closeGuard?.reply(requestId, reply),
  })
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  quitting = true
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
