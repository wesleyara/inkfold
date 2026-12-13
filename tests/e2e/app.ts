import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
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
 * `files` are passed on the command line, as the system does on double click.
 */
export async function launchApp(keep?: string, files: string[] = []): Promise<LaunchedApp> {
  const userData = keep ?? mkdtempSync(join(tmpdir(), 'inkfold-e2e-'))
  const packaged = process.env['E2E_PACKAGED']
  const app = await electron.launch({
    ...(packaged ? { executablePath: resolve(root, packaged) } : {}),
    args: [
      ...(packaged ? [] : [root]),
      `--user-data-dir=${userData}`,
      ...(process.env['CI'] ? ['--no-sandbox'] : []),
      ...files,
    ],
    env: appEnv(),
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

const appEnv = (): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  NODE_ENV: 'production',
  ELECTRON_RENDERER_URL: '',
})

/**
 * Starts the app again on a running instance's `userData`, as a double click does while it is
 * open. Resolves when the second process exits.
 */
export async function launchSecondInstance(userData: string, files: string[]): Promise<void> {
  const packaged = process.env['E2E_PACKAGED']
  const executable = packaged
    ? resolve(root, packaged)
    : (createRequire(import.meta.url)('electron') as string)
  const child = spawn(
    executable,
    [
      ...(packaged ? [] : [root]),
      `--user-data-dir=${userData}`,
      ...(process.env['CI'] ? ['--no-sandbox'] : []),
      ...files,
    ],
    { env: appEnv(), stdio: 'ignore' },
  )
  await once(child, 'exit')
}

/** Absolute path of a file in `tests/fixtures/`. */
export const fixture = (name: string): string => join(root, 'tests/fixtures', name)
