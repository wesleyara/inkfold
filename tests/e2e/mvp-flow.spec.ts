/**
 * The use case Inkfold was built for, from a new notebook to the exported PDF: pages picked from
 * several PDFs, blank pages between them, pen ink, a new order, and the file reopened.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'
import { fixture, launchApp, type LaunchedApp } from './app'
import { dragAbove, penOn, TIP } from './pointer'

interface Board {
  pages: { id: string }[]
  objects: { page: string; tool: string; points: [number, number, number][] }[]
}

let dir: string
let userData: string
let launched: LaunchedApp

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-mvp-'))
  userData = join(dir, 'user-data')
  launched = await launchApp(userData)
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Makes the next native dialogs answer with these paths instead of showing up. */
async function stubDialogs(open: string[], save: string): Promise<void> {
  await launched.app.evaluate(
    ({ dialog }, { open, save }) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: open })) as never
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: save })) as never
    },
    { open, save },
  )
}

const pageIds = (window: Page): Promise<string[]> =>
  window
    .getByTestId('thumbnail')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-page-id')!))

const thumb = (window: Page, n: number) =>
  window.getByRole('button', { name: `Page ${n}`, exact: true })

/** Draws one pen stroke on page `n`, pressing harder as it goes. */
async function drawWithPen(window: Page, n: number): Promise<void> {
  await thumb(window, n).click()
  await expect(window.getByTestId('page-position')).toHaveText(`${n} / 5`)
  const page = window.locator(`[data-page-index="${n - 1}"]`)
  await expect(page.locator('[data-rendered="true"]')).toHaveCount(1)
  const box = (await page.boundingBox())!
  const x = (step: number): number => box.x + box.width * (0.2 + step * 0.1)
  const y = box.y + 80
  const pen = await penOn(window)
  await pen('mousePressed', x(0), y, 'left', TIP, 0.2)
  for (let step = 1; step <= 5; step += 1) {
    await pen('mouseMoved', x(step), y + step * 6, 'left', TIP, 0.2 + step * 0.15)
  }
  await pen('mouseReleased', x(5), y + 30, 'left', 0)
}

const readBoard = (file: string): Board =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!))

async function exportTo(window: Page, file: string, annotations: boolean): Promise<PDFDocument> {
  await stubDialogs([], file)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  const dialog = window.getByTestId('export-dialog')
  const include = dialog.getByRole('checkbox', { name: 'Include annotations' })
  await include.setChecked(annotations)
  await window.getByRole('button', { name: 'Export 5 pages', exact: true }).click()
  await expect(dialog).toContainText(`Exported to ${file}`)
  await window.getByRole('button', { name: 'Close' }).first().click()
  await expect(dialog).toHaveCount(0)
  return PDFDocument.load(readFileSync(file))
}

/** The page's content streams, decoded. */
function contentOf(doc: PDFDocument, index: number): string {
  const contents = doc.getPage(index).node.Contents()
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents]
  return streams
    .map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1'))
    .join('\n')
}

/** The text drawn on a page: pdf-lib writes it as hex strings, one byte per character. */
const textOf = (doc: PDFDocument, index: number): string =>
  [...contentOf(doc, index).matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
    .map((match) => Buffer.from(match[1]!, 'hex').toString('latin1'))
    .join('')

test('builds a notebook from three PDFs, annotates, reorders, reopens and exports it', async () => {
  let { window } = launched
  const file = join(dir, 'Lecture.inkfold')
  const sources = ['sample-a.pdf', 'sample-b.pdf', 'sample-c.pdf']

  await window.getByRole('button', { name: 'New notebook' }).click()

  // One page from each PDF.
  await stubDialogs(sources.map(fixture), file)
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const importDialog = window.getByTestId('import-dialog')
  await importDialog.getByRole('button', { name: 'Page 2', exact: true }).click()
  await importDialog.getByRole('button', { name: 'sample-b.pdf', exact: true }).click()
  await importDialog.getByRole('button', { name: 'Page 1', exact: true }).click()
  await importDialog.getByRole('button', { name: 'sample-c.pdf', exact: true }).click()
  await importDialog.getByRole('button', { name: 'Page 4', exact: true }).click()
  await window.getByRole('button', { name: 'Import 3 pages' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')

  // Two blank pages at the end: one from the shortcut, one from the menu.
  await thumb(window, 3).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.getByTestId('page-count')).toHaveText('4 pages')
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Grid' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('5 pages')
  const [a, b, c, plain, grid] = await pageIds(window)

  // Ink on an imported page and on a blank one.
  await drawWithPen(window, 1)
  await drawWithPen(window, 5)

  // The grid page goes first and the first PDF page to before the plain one.
  await thumb(window, 1).click()
  await dragAbove(window, thumb(window, 1), thumb(window, 4))
  await expect.poll(() => pageIds(window)).toEqual([b, c, a, plain, grid])
  await thumb(window, 5).click()
  for (let i = 0; i < 4; i += 1) await window.keyboard.press('Alt+ArrowUp')
  const order = [grid, b, c, a, plain]
  await expect.poll(() => pageIds(window)).toEqual(order)

  await stubDialogs([], file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')

  const saved = readBoard(file)
  expect(saved.pages.map((p) => p.id)).toEqual(order)
  expect(saved.objects.map((o) => o.page).sort()).toEqual([a, grid].sort())
  for (const stroke of saved.objects) {
    expect(stroke.tool).toBe('pen')
    // The pen's pressure was recorded, not the 0.5 a mouse reports.
    const pressures = stroke.points.map((point) => point[2])
    expect(Math.min(...pressures)).toBeLessThan(0.3)
    expect(Math.max(...pressures)).toBeGreaterThan(0.8)
  }

  // Start the app again, so the notebook can only come from the file.
  await launched.close()
  launched = await launchApp(userData)
  window = launched.window
  await stubDialogs([file], file)
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('5 pages')
  expect(await pageIds(window)).toEqual(order)

  const exported = await exportTo(window, join(dir, 'annotated.pdf'), true)
  const clean = await exportTo(window, join(dir, 'clean.pdf'), false)

  expect(exported.getPageCount()).toBe(5)
  expect([0, 1, 2, 3, 4].map((i) => textOf(exported, i))).toEqual([
    '',
    'Sample B - page 1 of 2',
    'Sample C - page 4 of 5',
    'Sample A - page 2 of 3',
    '',
  ])
  // Letter for sample-b, A4 for the others; each blank page took its neighbor's size.
  const widths = exported.getPages().map((page) => Math.round(page.getWidth()))
  expect(widths).toEqual([595, 612, 595, 595, 595])

  // Ink adds content to the two pages it was drawn on, and to no other.
  const inked = [0, 1, 2, 3, 4].filter(
    (i) => contentOf(exported, i).length > contentOf(clean, i).length,
  )
  expect(inked).toEqual([0, 3])
})
