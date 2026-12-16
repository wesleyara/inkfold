import { expect, test } from '@playwright/test'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
})

test.afterEach(async () => {
  await launched.close()
})

/** Imports every page of each fixture, one after the other, into a new notebook. */
async function importPdfs(...names: string[]): Promise<void> {
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  const importer = window.getByTestId('import-dialog')
  for (const name of names) {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
    }, fixture(name))
    await window.getByRole('button', { name: 'Import PDF' }).click()
    await importer.getByRole('button', { name: 'Select all' }).click()
    await window.getByRole('button', { name: /^Import \d/ }).click()
    await expect(importer).toBeHidden()
  }
}

const status = () => launched.window.getByTestId('search-status')
const activeMatch = () => launched.window.locator('[data-testid="search-match"][data-active]')
const field = () => launched.window.getByRole('textbox', { name: 'Search in PDFs' })

test('finds text on a page that was never shown and goes there', async () => {
  const { window } = launched
  await importPdfs('long.pdf')

  await window.keyboard.press('Control+F')
  await expect(field()).toBeFocused()
  await field().fill('PAGE 187 of')

  await expect(status()).toHaveText('1 of 1')
  await expect(window.getByTestId('page-position')).toHaveText('187 / 200')
  await expect(activeMatch()).toBeInViewport()
  // Still on the drawing tool: Ctrl+F is not the formula shortcut.
  await expect(window.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await window.getByRole('button', { name: 'Undo' }).click()
  // The last edit is still the import: no formula block was added on top of it.
  await expect(window.getByTestId('page-count')).toHaveText('No pages')
})

test('steps through the matches of several PDFs, wrapping around', async () => {
  const { window } = launched
  await importPdfs('sample-a.pdf', 'sample-c.pdf')

  await window.getByTestId('toggle-search').click()
  await field().fill('page 2 of')
  await expect(status()).toHaveText('1 of 2')
  // The second PDF went in after the first page, so its page 2 comes first.
  await expect(window.getByTestId('page-position')).toHaveText('3 / 8')

  await field().press('Enter')
  await expect(status()).toHaveText('2 of 2')
  await expect(window.getByTestId('page-position')).toHaveText('7 / 8')
  await expect(activeMatch()).toBeInViewport()

  await window.keyboard.press('F3')
  await expect(status()).toHaveText('1 of 2')
  await field().press('Shift+Enter')
  await expect(status()).toHaveText('2 of 2')

  await field().fill('nothing like this')
  await expect(status()).toHaveText('No results')

  await field().press('Escape')
  await expect(window.getByTestId('search-bar')).toBeHidden()
  await expect(window.getByTestId('search-match')).toHaveCount(0)
  await expect(window.getByTestId('viewer')).toBeFocused()
})
