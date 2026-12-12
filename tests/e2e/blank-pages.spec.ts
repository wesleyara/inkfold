import { expect, test } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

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

  // the dialog starts from the last options and previews the five templates
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'More options…' }).click()
  const dialog = window.getByTestId('blank-dialog')
  await expect(dialog.locator('canvas')).toHaveCount(5)
  await expect(dialog.getByRole('radio', { name: 'Grid' })).toBeChecked()
  await dialog.getByRole('radio', { name: 'Dotted' }).check({ force: true })
  await dialog.getByRole('radio', { name: 'Letter' }).check({ force: true })
  await dialog.getByRole('button', { name: 'Light blue' }).click()
  await window.getByRole('button', { name: 'Add page' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')

  // the shortcut repeats the last options without a dialog
  await window.keyboard.press('Control+Shift+N')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')

  // the options were remembered in the notebook
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'More options…' }).click()
  await expect(dialog.getByRole('radio', { name: 'Dotted' })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: 'Letter' })).toBeChecked()
})
