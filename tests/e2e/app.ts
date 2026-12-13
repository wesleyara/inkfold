import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

const root = resolve(import.meta.dirname, '../..')

export interface LaunchedApp {
  app: ElectronApplication
  window: Page
  /** Closes the app and removes its temporary user data directory. */
  close: () => Promise<void>
}

/**
 * Launches the built app with an isolated `userData` folder, so tests never touch real settings.
 * Pass `keep` (a folder the test removes itself) to restart the app on the same one.
 * Set `E2E_PACKAGED` to a packaged executable (e.g. `dist/linux-unpacked/inkfold`) to run the
 * specs against the installer's app instead of `out/`.
 */
export async function launchApp(keep?: string): Promise<LaunchedApp> {
  const userData = keep ?? mkdtempSync(join(tmpdir(), 'inkfold-e2e-'))
  const packaged = process.env['E2E_PACKAGED']
  const app = await electron.launch({
    ...(packaged ? { executablePath: resolve(root, packaged) } : {}),
    args: [
      ...(packaged ? [] : [root]),
      `--user-data-dir=${userData}`,
      ...(process.env['CI'] ? ['--no-sandbox'] : []),
    ],
    env: { ...process.env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '' },
  })
  const window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  return {
    app,
    window,
    close: async () => {
      // Destroying the windows skips the unsaved changes guard, which would otherwise wait for an
      // answer. Both calls fail harmlessly when the test already made the app exit.
      await app
        .evaluate(({ BrowserWindow }) => {
          for (const win of BrowserWindow.getAllWindows()) win.destroy()
        })
        .catch(() => {})
      await app.close().catch(() => {})
      if (!keep) rmSync(userData, { recursive: true, force: true })
    },
  }
}

/** Absolute path of a file in `tests/fixtures/`. */
export const fixture = (name: string): string => join(root, 'tests/fixtures', name)
