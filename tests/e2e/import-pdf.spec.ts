import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-import-'))
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Makes the next native open dialog answer with `paths` instead of showing up. */
async function stubOpen(paths: string[]): Promise<void> {
  await launched.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
  }, paths)
}

test('imports two pages of a PDF and shows them in the notebook', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('No pages')

  await stubOpen([fixture('sample-a.pdf')])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await expect(dialog.getByRole('button', { name: /^Page \d$/ })).toHaveCount(3)

  // pick pages 1 and 3 from the range field; the thumbnails follow
  await dialog.getByLabel('Pages', { exact: true }).fill('1, 3')
  await expect(dialog.getByRole('button', { name: 'Page 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(dialog.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await window.getByRole('button', { name: 'Import 2 pages' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await expect(window.getByTestId('save-status')).toHaveText('Unsaved changes')
})

test('pages from several PDFs can be mixed, picked by clicking', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await stubOpen([fixture('sample-a.pdf'), fixture('sample-b.pdf')])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')

  await dialog.getByRole('button', { name: 'Page 2' }).click()
  await dialog.getByRole('button', { name: 'sample-b.pdf', exact: true }).click()
  await dialog.getByRole('button', { name: 'Page 1' }).click()
  await window.getByRole('button', { name: 'Import 2 pages' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
})

test('a file that is not a PDF shows a clear error and imports nothing', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  const broken = join(dir, 'broken.pdf')
  writeFileSync(broken, 'this is not a PDF')
  await stubOpen([broken])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await expect(dialog.getByRole('alert')).toContainText('broken.pdf is not a valid PDF')
  await expect(window.getByRole('button', { name: /^Import \d+ page/ })).toHaveCount(0)
  await expect(window.getByRole('button', { name: 'Import pages' })).toBeDisabled()
})
