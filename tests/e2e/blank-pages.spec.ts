import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

/** Template of each page, in notebook order, as the thumbnails show them. */
const templates = (window: Page): Promise<(string | null)[]> =>
  window
    .getByTestId('thumbnail')
    .evaluateAll((thumbs) => thumbs.map((thumb) => thumb.getAttribute('data-template')))

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
  await launched.window.getByRole('button', { name: 'New notebook' }).click()
})

test.afterEach(async () => {
  await launched.close()
})

test('adds blank pages from the menu, the options dialog and the shortcut', async () => {
  const { window } = launched
  await expect(window.getByTestId('page-count')).toHaveText('No pages')

  // quick add from the menu
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Grid' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await expect(window.getByTestId('save-status')).toHaveText('Unsaved changes')

  // a quick add does not change what the dialog starts from; it previews the five templates
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'More options…' }).click()
  const dialog = window.getByTestId('blank-dialog')
  await expect(dialog.locator('canvas')).toHaveCount(5)
  await expect(dialog.getByRole('radio', { name: 'Plain' })).toBeChecked()
  await dialog.getByRole('radio', { name: 'Dotted' }).check({ force: true })
  await dialog.getByRole('radio', { name: 'Letter' }).check({ force: true })
  await dialog.getByRole('button', { name: 'Light blue' }).click()
  await window.getByRole('button', { name: 'Add page' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')

  // the quick adds are plain, whatever was added before
  await window.keyboard.press('Control+Shift+N')
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Add page (Plain)' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('4 pages')
  await expect.poll(() => templates(window)).toEqual(['grid', 'dotted', 'plain', 'plain'])

  // the dialog options were remembered in the notebook
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'More options…' }).click()
  await expect(dialog.getByRole('radio', { name: 'Dotted' })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: 'Letter' })).toBeChecked()
})

test('the default template can be changed and survives a restart', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkfold-e2e-'))
  let restarted = await launchApp(userData)
  try {
    let { window } = restarted
    await window.getByRole('button', { name: 'New notebook' }).click()
    await window.getByTestId('add-page-menu').click()
    await window.getByRole('menuitem', { name: 'More options…' }).click()
    const dialog = window.getByTestId('blank-dialog')
    await dialog.getByRole('radio', { name: 'Grid' }).check({ force: true })
    await dialog.getByRole('checkbox', { name: 'Use this template as the default' }).check()
    await window.getByRole('button', { name: 'Add page', exact: true }).click()
    await window.getByTestId('add-page-menu').click()
    await window.getByRole('menuitem', { name: 'Add page (Grid)' }).click()
    await expect.poll(() => templates(window)).toEqual(['grid', 'grid'])
    await restarted.close()

    restarted = await launchApp(userData)
    window = restarted.window
    await window.getByRole('button', { name: 'New notebook' }).click()
    await window.keyboard.press('Control+Shift+N')
    await expect.poll(() => templates(window)).toEqual(['grid'])
  } finally {
    await restarted.close()
    rmSync(userData, { recursive: true, force: true })
  }
})

test('the "+" and the context menu insert the chosen template after that page', async () => {
  const { window } = launched
  await window.keyboard.press('Control+Shift+N')
  await window.keyboard.press('Control+Shift+N')
  await expect.poll(() => templates(window)).toEqual(['plain', 'plain'])

  await window.getByRole('button', { name: 'Insert a blank page after page 1' }).click()
  await window.getByRole('menuitem', { name: 'Dotted' }).click()
  await expect.poll(() => templates(window)).toEqual(['plain', 'dotted', 'plain'])

  // the last page is the one clicked, while the first stays current
  const thumbs = window.getByTestId('thumbnail')
  await thumbs.nth(0).click()
  await thumbs.nth(2).click({ modifiers: ['Control'] })
  await thumbs.nth(0).click({ modifiers: ['Control'] })
  await thumbs.nth(0).click({ modifiers: ['Control'] })
  await thumbs.nth(2).click({ button: 'right' })
  await window.getByRole('menuitem', { name: 'Insert a blank page' }).click()
  await window.getByRole('menuitem', { name: 'Grid' }).click()
  await expect.poll(() => templates(window)).toEqual(['plain', 'dotted', 'plain', 'grid'])

  // the dialog opened from the "+" inserts there too, without asking where
  await window.getByRole('button', { name: 'Insert a blank page after page 1' }).click()
  await window.getByRole('menuitem', { name: 'More options…' }).click()
  const dialog = window.getByTestId('blank-dialog')
  await expect(dialog.getByRole('radio', { name: 'At the end' })).toHaveCount(0)
  await dialog.getByRole('radio', { name: 'Lined' }).check({ force: true })
  await window.getByRole('button', { name: 'Add page', exact: true }).click()
  await expect.poll(() => templates(window)).toEqual(['plain', 'lined', 'dotted', 'plain', 'grid'])
})
