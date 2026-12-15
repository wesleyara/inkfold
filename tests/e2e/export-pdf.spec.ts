import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

/** A4 and Letter widths: sample-a and sample-b, so the order shows in the page sizes. */
const A4 = 595
const LETTER = 612

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-export-'))
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
    },
    [fixture('sample-b.pdf')],
  )
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const importDialog = window.getByTestId('import-dialog')
  await importDialog.getByRole('button', { name: 'Select all' }).click()
  await window.getByRole('button', { name: 'Import 2 pages' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await window.keyboard.press('Control+Shift+N')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Exports through the dialog, after `choose` sets its options, and reads the file back. */
async function exportTo(
  name: string,
  button: string,
  choose: () => Promise<void> = async () => {},
): Promise<PDFDocument> {
  const { window, app } = launched
  const file = join(dir, name)
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, file)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  await choose()
  await window.getByRole('button', { name: button, exact: true }).click()
  await expect(window.getByTestId('export-dialog')).toContainText(`Exported to ${file}`)
  await window.getByRole('button', { name: 'Close' }).first().click()
  await expect(window.getByTestId('export-dialog')).toHaveCount(0)
  return PDFDocument.load(readFileSync(file))
}

const widths = (doc: PDFDocument): number[] => doc.getPages().map((p) => Math.round(p.getWidth()))

test('exports the whole notebook, a range and the pages without annotations', async () => {
  const { window } = launched
  // Ink on the first page.
  const first = window.locator('[data-page-index="0"]')
  await window.getByRole('button', { name: 'Page 1', exact: true }).click()
  await expect(window.getByTestId('page-position')).toHaveText('1 / 3')
  await expect(first.locator('[data-rendered="true"]')).toHaveCount(1)
  const box = (await first.boundingBox())!
  await window.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3)
  await window.mouse.down()
  await window.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 8 })
  await window.mouse.up()
  await expect
    .poll(() =>
      first.locator('canvas[data-ink="pen"]').evaluate((canvas: HTMLCanvasElement) => {
        if (canvas.width === 0) return false
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
        return data.some((value, i) => i % 4 === 3 && value > 0)
      }),
    )
    .toBe(true)

  const all = await exportTo('all.pdf', 'Export 3 pages')
  // The blank page takes the size of its neighbor.
  expect(widths(all)).toEqual([LETTER, LETTER, LETTER])

  const range = await exportTo('range.pdf', 'Export 2 pages', async () => {
    await window.getByRole('radio', { name: 'A range of pages' }).check()
    await window.getByTestId('export-dialog').getByLabel('Pages', { exact: true }).fill('2-3')
  })
  expect(range.getPageCount()).toBe(2)

  const clean = await exportTo('clean.pdf', 'Export 3 pages', async () => {
    await window.getByRole('checkbox', { name: 'Include annotations' }).uncheck()
  })
  expect(clean.getPageCount()).toBe(3)

  // The stroke adds content to the first page only when annotations are included.
  const streams = (doc: PDFDocument): number => doc.getPage(0).node.Contents()!.toString().length
  expect(streams(all)).toBeGreaterThan(streams(clean))
})

test('keeps the order of pages from different PDFs', async () => {
  const { window, app } = launched
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
    },
    [fixture('sample-a.pdf')],
  )
  await window.getByRole('button', { name: 'Import PDF' }).click()
  await window.getByTestId('import-dialog').getByRole('button', { name: 'Page 1' }).click()
  await window.getByRole('radio', { name: 'At the end' }).check()
  await window.getByRole('button', { name: 'Import 1 page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('4 pages')

  const doc = await exportTo('mixed.pdf', 'Export 4 pages')
  expect(widths(doc)).toEqual([LETTER, LETTER, LETTER, A4])
})

test('exports a protected PDF as images, in order, with the notice', async () => {
  const { window, app } = launched
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
    },
    [fixture('owner-locked.pdf')],
  )
  await window.getByRole('button', { name: 'Import PDF' }).click()
  await window.getByTestId('import-dialog').getByRole('button', { name: 'Select all' }).click()
  await window.getByRole('radio', { name: 'At the end' }).check()
  await window.getByRole('button', { name: /^Import \d+ pages?$/ }).click()
  await expect(window.getByTestId('page-count')).not.toHaveText('3 pages')
  const total = Number((await window.getByTestId('page-count').innerText()).split(' ')[0])

  await window.getByRole('button', { name: 'Export PDF' }).click()
  await expect(window.getByTestId('export-dialog')).toContainText('exported as images')
  await window.getByRole('button', { name: 'Cancel' }).click()

  const doc = await exportTo('owner-locked.pdf', `Export ${total} pages`)
  expect(doc.getPageCount()).toBe(total)
  expect(widths(doc).slice(0, 2)).toEqual([LETTER, LETTER])
  expect(
    widths(doc)
      .slice(3)
      .every((w) => w === LETTER),
  ).toBe(true)
})
