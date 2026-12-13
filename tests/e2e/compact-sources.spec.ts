import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string
let target: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-compact-'))
  target = join(dir, 'Compact.inkfold')
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, target)
  await launched.window.getByRole('button', { name: 'New notebook' }).click()
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

async function stubOpen(paths: string[]): Promise<void> {
  await launched.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: paths })) as never
  }, paths)
}

async function importPages(file: string, range: string, button: string): Promise<void> {
  const { window } = launched
  await stubOpen([fixture(file)])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await dialog.getByLabel('Pages', { exact: true }).fill(range)
  await window.getByRole('button', { name: button }).click()
  await expect(dialog).toHaveCount(0)
}

async function save(): Promise<void> {
  await launched.window.keyboard.press('Control+S')
  await expect(launched.window.getByTestId('save-status')).toHaveText('All changes saved')
}

/** Each stored PDF as `name`, page count and size, checking it matches `board.json`. */
async function storedSources(): Promise<{ name: string; pages: number; bytes: number }[]> {
  const files = unzipSync(new Uint8Array(readFileSync(target)))
  const board = JSON.parse(strFromU8(files['board.json']!))
  expect(Object.keys(files).filter((f) => f.startsWith('sources/'))).toHaveLength(
    board.sources.length,
  )
  return Promise.all(
    board.sources.map(async (source: { hash: string; name: string }) => {
      const pdf = files[`sources/${source.hash}.pdf`]!
      const pages = (await PDFDocument.load(pdf)).getPageCount()
      return { name: source.name, pages, bytes: pdf.length }
    }),
  )
}

test('saves only the used pages of a long PDF, and reopens them in order', async () => {
  const { window } = launched
  await importPages('long.pdf', '5, 100, 180', 'Import 3 pages')
  await save()

  const [source, ...others] = await storedSources()
  expect(others).toEqual([])
  expect(source).toMatchObject({ name: 'long.pdf', pages: 3 })
  expect(statSync(target).size).toBeLessThan(statSync(fixture('long.pdf')).size / 5)

  const thumbs = window.getByTestId('thumbnail')
  const ids = () => thumbs.evaluateAll((els) => els.map((el) => el.getAttribute('data-page-id')))
  const before = await ids()
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await stubOpen([target])
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(thumbs).toHaveCount(3)
  expect(await ids()).toEqual(before)
  // drawn: the page canvas has dark pixels from the PDF's text
  await expect
    .poll(() =>
      window.locator('canvas').evaluateAll((canvases) =>
        (canvases as HTMLCanvasElement[]).some((canvas) => {
          if (!canvas.width || !canvas.height) return false
          const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
          return data.some((v, i) => i % 4 === 0 && v < 128 && data[i + 3]! > 128)
        }),
      ),
    )
    .toBe(true)
})

test('drops a PDF with no pages left, and writes it again after undo', async () => {
  const { window } = launched
  // the second import goes after the current page, so page 1 stays the only page of sample-b
  await importPages('sample-b.pdf', '1', 'Import 1 page')
  await importPages('sample-a.pdf', '1-2', 'Import 2 pages')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  await save()
  const names = async () => (await storedSources()).map((s) => s.name)
  expect(await names()).toEqual(['sample-b.pdf', 'sample-a.pdf'])

  await window.getByRole('button', { name: 'Page 1', exact: true }).click()
  await window.keyboard.press('Delete')
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await save()
  await expect.poll(names).toEqual(['sample-a.pdf'])

  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  await save()
  await expect.poll(names).toEqual(['sample-b.pdf', 'sample-a.pdf'])
})
