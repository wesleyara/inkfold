import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-outline-'))
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Imports pages of a fixture into a new notebook, through the import dialog. */
async function importPdf(name: string, range: string): Promise<void> {
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, fixture(name))
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const importer = window.getByTestId('import-dialog')
  await importer.getByLabel('Pages', { exact: true }).fill(range)
  await window.getByRole('button', { name: /^Import \d/ }).click()
  await expect(importer).toBeHidden()
}

const entry = (name: string) =>
  launched.window.getByTestId('outline-entry').filter({ hasText: name })
const currentThumb = () => launched.window.locator('[data-testid="thumbnail"][aria-current="page"]')

test('goes to the right page, also after reordering, saving and reopening', async () => {
  const { window, app } = launched
  const file = join(dir, 'Outline.inkfold')
  // Source pages 1, 2, 3, 5 and 6: Section 2.1 (page 4) is left out.
  await importPdf('outline.pdf', '1-3, 5-6')
  await window.getByRole('tab', { name: 'Outline' }).click()

  await entry('Chapter 3').click()
  await window.getByRole('tab', { name: 'Pages' }).click()
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '3')

  // Move that page to the top; the entry follows it.
  await currentThumb().focus()
  for (let i = 0; i < 3; i++) await window.keyboard.press('Alt+ArrowUp')
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '0')
  await window.getByRole('tab', { name: 'Outline' }).click()
  await entry('Appendix').click()
  await entry('Chapter 3').click()
  await expect(entry('Chapter 3')).toHaveAttribute('aria-current', 'page')
  await expect(entry('Chapter 3')).toContainText('1')

  // Chapter 2 starts closed, and its section was not imported.
  await expect(entry('Section 2.1')).toHaveCount(0)
  await window.getByRole('button', { name: 'Expand Chapter 2' }).click()
  await expect(entry('Section 2.1')).toHaveAttribute('aria-disabled', 'true')
  await entry('Section 2.1').hover()
  await expect(window.getByRole('tooltip')).toHaveText('This page is not in the notebook')

  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await expect(window.getByRole('button', { name: 'New notebook' })).toBeVisible()
  await window.keyboard.press('Control+O')

  await entry('Appendix').click()
  await expect(entry('Appendix')).toHaveAttribute('aria-current', 'page')
  await expect(entry('Appendix')).toContainText('5')
})

test('says so when the PDF has no outline', async () => {
  await importPdf('sample-a.pdf', '1-3')
  await launched.window.getByRole('tab', { name: 'Outline' }).click()
  await expect(launched.window.getByTestId('outline-empty')).toBeVisible()
})

test('reads the outline of a notebook saved without one, without changing it', async () => {
  const { window, app } = launched
  const file = join(dir, 'Old.inkfold')
  await importPdf('outline.pdf', '1-6')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await expect(window.getByRole('button', { name: 'New notebook' })).toBeVisible()

  // As saved by a version that did not keep outlines.
  const files = unzipSync(new Uint8Array(readFileSync(file)))
  const board = JSON.parse(strFromU8(files['board.json']!))
  delete board.sources[0].outline
  const { mimetype, ...others } = files
  writeFileSync(
    file,
    zipSync({
      mimetype: [mimetype!, { level: 0 }],
      ...others,
      'board.json': strToU8(JSON.stringify(board)),
    }),
  )

  await window.keyboard.press('Control+O')
  await window.getByRole('tab', { name: 'Outline' }).click()
  await expect(entry('Chapter 3')).toBeVisible()
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
})
