import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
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

test('a password protected PDF says so, and the other PDFs still import', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await stubOpen([fixture('locked.pdf'), fixture('sample-b.pdf')])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await expect(dialog.getByRole('alert')).toContainText('locked.pdf is protected by a password')
  await dialog.getByRole('button', { name: 'Page 2' }).click()
  await window.getByRole('button', { name: 'Import 1 page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
})

/** Dispatches the drag events a file manager would, carrying real `File` objects. */
async function dropFiles(window: LaunchedApp['window'], names: string[]): Promise<void> {
  const files = names.map((name) => ({
    name,
    bytes: [...readFileSync(fixture(name))],
  }))
  await window.evaluate((files) => {
    const transfer = new DataTransfer()
    for (const f of files) {
      transfer.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: 'application/pdf' }))
    }
    const target = document.querySelector('.notebook')!
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(
        new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }),
      )
    }
  }, files)
}

test('dropping PDFs on the window opens the dialog with them, and more can be added', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()

  await dropFiles(window, ['sample-a.pdf'])
  const dialog = window.getByTestId('import-dialog')
  await expect(dialog.getByRole('button', { name: /^Page \d$/ })).toHaveCount(3)

  // a second drop while the dialog is open adds to the list
  await dropFiles(window, ['sample-b.pdf'])
  await expect(dialog.getByRole('button', { name: 'sample-b.pdf', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Page 1' }).click()
  await window.getByRole('button', { name: 'Import 1 page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
})

test('a file dropped on the start screen does not navigate the window', async () => {
  const { window } = launched
  const before = window.url()
  const prevented = await window.evaluate(() => {
    const event = new DragEvent('drop', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(prevented).toBe(true)
  expect(window.url()).toBe(before)
})

test('the saved notebook holds the PDF once, even when imported twice', async () => {
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  for (const pages of ['1', '3']) {
    await stubOpen([fixture('sample-a.pdf')])
    await window.getByRole('button', { name: 'Import PDF' }).click()
    const dialog = window.getByTestId('import-dialog')
    await dialog.getByLabel('Pages', { exact: true }).fill(pages)
    await window.getByRole('button', { name: 'Import 1 page' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')

  const target = join(dir, 'Imported.inkfold')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, target)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')

  const files = unzipSync(new Uint8Array(readFileSync(target)))
  const entries = Object.keys(files).filter((f) => f.startsWith('sources/'))
  expect(entries).toHaveLength(1)
  // only the two used pages are written, under the hash of what was written
  const stored = files[entries[0]!]!
  const hash = createHash('sha256').update(stored).digest('hex')
  expect(entries[0]).toBe(`sources/${hash}.pdf`)
  expect((await PDFDocument.load(stored)).getPageCount()).toBe(2)
  const board = JSON.parse(strFromU8(files['board.json']!))
  expect(board.sources).toEqual([
    { id: expect.any(String), hash, name: 'sample-a.pdf', pageCount: 2 },
  ])
  expect(board.pages.map((p: { sourcePage: number }) => p.sourcePage)).toEqual([1, 2])
  expect(new Set(board.pages.map((p: { source: string }) => p.source))).toEqual(
    new Set([board.sources[0].id]),
  )
})
