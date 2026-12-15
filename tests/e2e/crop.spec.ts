import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { fixture, launchApp, type LaunchedApp } from './app'

interface Saved {
  sources: { hash: string; pageCount: number }[]
  pages: { id: string; type: string; sourcePage?: number }[]
  objects: { type: string; page: string; source: string; sourcePage: number; rect: number[] }[]
}

let launched: LaunchedApp
let dir: string
let file: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-crop-'))
  file = join(dir, 'Crop.inkfold')
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: paths[1] })) as never
    },
    [fixture('sample-b.pdf'), file],
  )
  await window.getByRole('button', { name: 'Import PDF' }).click()
  await window.getByTestId('import-dialog').getByRole('button', { name: 'Select all' }).click()
  await window.getByRole('button', { name: 'Import 2 pages' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  // The blank page goes after the current one: PDF page 1, blank, PDF page 2.
  await window.keyboard.press('Control+Shift+N')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const read = (): Saved => {
  const files = unzipSync(new Uint8Array(readFileSync(file)))
  return JSON.parse(strFromU8(files['board.json']!)) as Saved
}

/** Whether the crop layer of the page at `index` has anything drawn. */
const cropDrawn = (index: number) =>
  launched.window
    .locator(`[data-page-index="${index}"] canvas[data-layer="crops"]`)
    .evaluate((canvas: HTMLCanvasElement) => {
      if (canvas.width === 0) return false
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      return data.some((value, i) => i % 4 === 3 && value > 0)
    })

test('cuts a region of the last page, pastes it on a blank page, and keeps it after the PDF pages go', async () => {
  const { window, app } = launched

  // Cut a region of the second PDF page, which is the third of the notebook.
  await window.getByRole('button', { name: 'Page 3', exact: true }).click()
  await expect(window.getByTestId('page-position')).toHaveText('3 / 3')
  const second = window.locator('[data-page-index="2"]')
  await expect(second.locator('[data-rendered="true"]')).toHaveCount(1)
  await window.keyboard.press('c')
  await expect(window.getByRole('button', { name: 'Crop region' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const box = (await second.boundingBox())!
  await window.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.25)
  await window.mouse.down()
  await window.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.6, { steps: 8 })
  await window.mouse.up()
  await expect(window.getByTestId('crop-hint')).toContainText('Region copied')

  // Paste it on the blank page: it is drawn, and saved as a crop of source page 2.
  await window.getByRole('button', { name: 'Page 2', exact: true }).click()
  await expect(window.getByTestId('page-position')).toHaveText('2 / 3')
  await window.keyboard.press('Control+V')
  await expect.poll(() => cropDrawn(1)).toBe(true)
  await expect.poll(() => read().objects.filter((o) => o.type === 'crop').length).toBe(1)
  const blank = read().pages.find((p) => p.type === 'blank')!
  expect(read().objects[0]).toMatchObject({ page: blank.id, sourcePage: 2 })

  // Delete both PDF pages: only the crop still needs the PDF.
  await window.getByTestId('thumbnail').first().click()
  await window
    .getByTestId('thumbnail')
    .nth(2)
    .click({ modifiers: ['Control'] })
  await window.keyboard.press('Delete')
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  const saved = read()
  expect(saved.pages.map((p) => p.type)).toEqual(['blank'])
  expect(saved.sources).toHaveLength(1)
  expect(saved.sources[0]!.pageCount).toBe(1)
  // Page 2 became page 1 of the compacted PDF.
  expect(saved.objects[0]).toMatchObject({ type: 'crop', sourcePage: 1 })

  // Reopen: the region is still drawn, from the saved PDF.
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
    },
    [file],
  )
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await expect.poll(() => cropDrawn(0)).toBe(true)

  // Exported as the PDF's own vectors, not a picture.
  const out = join(dir, 'out.pdf')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, out)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  await window.getByRole('button', { name: 'Export 1 page', exact: true }).click()
  await expect(window.getByTestId('export-dialog')).toContainText(`Exported to ${out}`)
  const exported = await PDFDocument.load(readFileSync(out))
  const xobjects = exported.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const names = xobjects.keys().map(String)
  expect(names.some((n) => n.startsWith('/Crop'))).toBe(true)
})
