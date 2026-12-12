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

/** Launches the built app with an isolated `userData` folder, so tests never touch real settings. */
export async function launchApp(): Promise<LaunchedApp> {
  const userData = mkdtempSync(join(tmpdir(), 'inkfold-e2e-'))
  const app = await electron.launch({
    args: [root, `--user-data-dir=${userData}`, ...(process.env['CI'] ? ['--no-sandbox'] : [])],
    env: { ...process.env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '' },
  })
  const window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  return {
    app,
    window,
    close: async () => {
      await app.close()
      rmSync(userData, { recursive: true, force: true })
    },
  }
}

/** Absolute path of a file in `tests/fixtures/`. */
export const fixture = (name: string): string => join(root, 'tests/fixtures', name)
