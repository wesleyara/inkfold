import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import type { IpcEventChannel } from '@shared/ipc'
import { createCloseGuard, type CloseGuard } from './close-guard'
import { registerIpcHandlers } from './ipc'
import { notebookFromArgv } from './open-request'

/** The icon lives next to the app (extraResources) once packaged, and in the repo's resources/ folder in dev. */
function appIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../resources/icon.png')
}

/** The app is quitting (not just closing a window), so quit again once the window allows it. */
let quitting = false
let closeGuard: CloseGuard | null = null
/** Notebook the system asked to open, until the renderer takes it. The last request wins. */
let openRequest: string | null = null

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

/** The window comes to the front, and takes the notebook if there is one. */
function onSecondInstance(path: string | null): void {
  if (path) openRequest = path
  // Before `ready` there is no window yet; the one being created takes the request.
  if (!app.isReady()) return
  const [win] = BrowserWindow.getAllWindows()
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
  const channel: IpcEventChannel = 'app:open-requested'
  if (path) win.webContents.send(channel)
}

function takeOpenRequest(): string | null {
  const path = openRequest
  openRequest = null
  return path
}

/** Parsed here, not by the running instance: relative paths are relative to this process. */
const requested = notebookFromArgv(process.argv, {
  cwd: process.cwd(),
  defaultApp: process.defaultApp,
})

// One instance: opening a notebook from the system goes to the window that is already open.
if (!app.requestSingleInstanceLock({ path: requested })) {
  app.quit()
} else {
  openRequest = requested
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    onSecondInstance((data as { path: string | null } | null)?.path ?? null)
  })

  void app.whenReady().then(() => {
    registerIpcHandlers({
      onCloseReply: (requestId, reply) => closeGuard?.reply(requestId, reply),
      takeOpenRequest,
    })
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}
app.on('before-quit', () => {
  quitting = true
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
