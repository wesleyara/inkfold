import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-close-'))
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const emptyBoard = { schemaVersion: 1, sources: [], pages: [], objects: [], tags: [] }

const savedPages = (path: string): unknown[] => {
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  return JSON.parse(strFromU8(files['board.json']!)).pages
}

const closeWindow = (): Promise<void> =>
  launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())

const quit = (): Promise<void> => launched.app.evaluate(({ app }) => void app.quit())

/**
 * Clicks a button that makes the app exit. The window can be destroyed before Playwright finishes
 * the click, which then fails with "page closed"; the exit is what shows that the click worked.
 */
async function clickAndExit(button: Locator): Promise<void> {
  const closed = launched.app.waitForEvent('close')
  await Promise.all([closed, button.click().catch(() => {})])
}

async function openNotebook(path: string): Promise<void> {
  await launched.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, path)
  await launched.window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(launched.window.getByRole('heading', { name: 'Notes' })).toBeVisible()
}

async function openSavedNotebook(): Promise<string> {
  const path = join(dir, 'Notes.inkfold')
  const board = { ...emptyBoard, preferences: {} }
  writeFileSync(path, zipSync({ 'board.json': strToU8(JSON.stringify(board)) }))
  await openNotebook(path)
  return path
}

async function addPage(): Promise<void> {
  await launched.window.keyboard.press('Control+Shift+N')
  await expect(launched.window.getByTestId('save-status')).toHaveText('Unsaved changes')
}

async function newNotebookWithPage(): Promise<void> {
  await launched.window.getByRole('button', { name: 'New notebook' }).click()
  await addPage()
}

for (const [how, trigger] of [
  ['closing the window', closeWindow],
  ['quitting the app', quit],
] as const) {
  test(`${how} right after an edit saves it`, async () => {
    const path = await openSavedNotebook()
    await addPage()
    const closed = launched.app.waitForEvent('close')
    await trigger()
    await closed
    expect(savedPages(path)).toHaveLength(1)

    await launched.close()
    launched = await launchApp()
    await openNotebook(path)
    await expect(launched.window.getByTestId('page-count')).toHaveText('1 page')
  })
}

test('an unsaved new notebook asks first, and Cancel keeps the window', async () => {
  const { window } = launched
  await newNotebookWithPage()
  const dialog = window.getByRole('dialog', { name: 'Save changes before closing?' })

  await quit()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(window.getByTestId('page-count')).toHaveText('1 page')

  await closeWindow()
  // A key press does not wait for the dialog, unlike a click on one of its buttons.
  await expect(dialog).toBeVisible()
  await window.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await closeWindow()
  await clickAndExit(dialog.getByRole('button', { name: "Don't save" }))
})

test('Save in the dialog writes the new notebook and then closes', async () => {
  const { window, app } = launched
  const path = join(dir, 'Fresh.inkfold')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
  }, path)
  await newNotebookWithPage()
  await closeWindow()
  await clickAndExit(
    window
      .getByRole('dialog', { name: 'Save changes before closing?' })
      .getByRole('button', { name: 'Save', exact: true }),
  )
  expect(savedPages(path)).toHaveLength(1)
})

test('a frozen renderer does not keep the window open', async () => {
  const { window, app } = launched
  await window.evaluate(() => {
    setTimeout(() => {
      for (;;);
    })
  })
  const closed = app.waitForEvent('close', { timeout: 15_000 })
  await closeWindow()
  await closed
})
