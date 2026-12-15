import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { strFromU8, unzipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

interface Mark {
  id: string
  type: string
  shape?: string
  points?: [number, number][]
  closed?: boolean
  text?: string
  x?: number
  y?: number
  width?: number
  size?: number
  font?: string
  color: string
}

let launched: LaunchedApp
let dir: string
let file: string
/** The label of the shape tool's button, which names the kind in use. */
let shapeName = 'Line'

test.beforeEach(async () => {
  shapeName = 'Line'
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-shapes-'))
  file = join(dir, 'Shapes.inkfold')
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  // The whole page in view, so every point of it can be reached with the mouse.
  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: 'Fit page' }).click()
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A point of the first page, as fractions of its box. */
async function at(x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await launched.window.locator('[data-page-index="0"]').boundingBox())!
  return { x: box.x + box.width * x, y: box.y + box.height * y }
}

async function drag(from: [number, number], to: [number, number], shift = false): Promise<void> {
  const { window } = launched
  const [a, b] = await Promise.all([at(...from), at(...to)])
  await window.mouse.move(a.x, a.y)
  if (shift) await window.keyboard.down('Shift')
  await window.mouse.down()
  await window.mouse.move(b.x, b.y, { steps: 8 })
  await window.mouse.up()
  if (shift) await window.keyboard.up('Shift')
}

async function click(x: number, y: number): Promise<void> {
  const p = await at(x, y)
  await launched.window.mouse.click(p.x, p.y)
}

const read = (): Mark[] =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!)).objects

const pageSize = (): [number, number] =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!)).pages[0].size

/** Waits for the autosave to hold `count` objects. */
async function saved(count: number): Promise<Mark[]> {
  await expect.poll(() => read().length).toBe(count)
  return read()
}

/** Picks a kind of shape from the shape tool's panel. */
async function pickShape(kind: string): Promise<void> {
  const { window } = launched
  await window.keyboard.press('s')
  await window.getByRole('button', { name: shapeName, exact: true }).click()
  await window.getByRole('radio', { name: kind }).click()
  await expect(window.getByRole('button', { name: kind, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  shapeName = kind
}

test('drags out a rectangle, and a square with Shift', async () => {
  await pickShape('Rectangle')
  await drag([0.2, 0.2], [0.6, 0.3])
  await drag([0.2, 0.5], [0.5, 0.55], true)
  const [rect, square] = await saved(2)
  expect(rect).toMatchObject({ type: 'shape', shape: 'rect' })
  const [a, b] = rect!.points!
  expect(b![0] - a![0]).toBeGreaterThan(b![1] - a![1])
  const [c, d] = square!.points!
  expect(Math.abs(d![0] - c![0])).toBeCloseTo(Math.abs(d![1] - c![1]), 1)
})

test('draws lines, arrows, ellipses and axes', async () => {
  for (const [name, kind, y] of [
    ['Line', 'line', 0.15],
    ['Arrow', 'arrow', 0.3],
    ['Ellipse', 'ellipse', 0.45],
    ['Coordinate axes', 'axes', 0.6],
  ] as const) {
    await pickShape(name)
    await drag([0.2, y], [0.6, y + 0.1])
    await expect.poll(() => read().at(-1)?.shape).toBe(kind)
  }
  expect(read().map((o) => o.shape)).toEqual(['line', 'arrow', 'ellipse', 'axes'])
})

test('places a polygon anchor by anchor, edits the last one and closes it', async () => {
  const { window } = launched
  await pickShape('Polygon')
  await click(0.3, 0.3)
  await click(0.6, 0.3)
  await click(0.6, 0.6)
  await click(0.4, 0.7)
  // The last anchor is removed, then moved with the arrow keys.
  await window.keyboard.press('Backspace')
  await window.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => read().length).toBe(0)
  // Pressing the first anchor closes the shape.
  await click(0.3, 0.3)
  const [polygon] = await saved(1)
  expect(polygon).toMatchObject({ shape: 'polygon', closed: true })
  expect(polygon!.points).toHaveLength(3)
})

test('finishes a smooth curve with Enter, and Escape drops it', async () => {
  const { window } = launched
  await pickShape('Smooth curve')
  await click(0.2, 0.3)
  await click(0.4, 0.5)
  await click(0.7, 0.3)
  await window.keyboard.press('Enter')
  const [curve] = await saved(1)
  expect(curve).toMatchObject({ shape: 'curve' })
  expect(curve!.closed).toBeUndefined()
  await click(0.2, 0.7)
  await click(0.5, 0.8)
  await window.keyboard.press('Escape')
  await window.waitForTimeout(300)
  expect(read()).toHaveLength(1)
})

test('types a text box, saves it, and reopens it with a click', async () => {
  const { window } = launched
  await window.keyboard.press('t')
  await drag([0.2, 0.2], [0.7, 0.2])
  const editor = window.getByTestId('text-editor')
  await expect(editor).toBeFocused()
  await window.keyboard.type('Answer: 42')
  await window.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  const [text] = await saved(1)
  expect(text).toMatchObject({ type: 'text', text: 'Answer: 42', font: 'sans', size: 14 })
  expect(text!.width).toBeGreaterThan(100)

  // Clicking the text edits it; typing more replaces the saved text on blur.
  const p = await at(0.25, 0.2)
  await window.mouse.click(p.x + 5, p.y + 8)
  await expect(editor).toBeFocused()
  await window.keyboard.press('End')
  await window.keyboard.type('!')
  await window.keyboard.press('Escape')
  await expect.poll(() => read()[0]?.text).toBe('Answer: 42!')
})

test('the lasso moves shapes and text together, and the eraser removes them', async () => {
  const { window } = launched
  await pickShape('Rectangle')
  await drag([0.2, 0.2], [0.4, 0.3])
  await window.keyboard.press('t')
  await click(0.5, 0.5)
  await window.keyboard.type('Move me')
  await window.keyboard.press('Escape')
  await saved(2)
  const before = read()

  await window.keyboard.press('l')
  await window.keyboard.press('Shift+L')
  await drag([0.1, 0.1], [0.9, 0.7])
  await expect(window.getByTestId('selection-box')).toBeVisible()
  const grab = await at(0.3, 0.25)
  await window.mouse.move(grab.x, grab.y)
  await window.mouse.down()
  await window.mouse.move(grab.x + 60, grab.y + 40, { steps: 6 })
  await window.mouse.up()
  await expect.poll(() => read()[0]?.points?.[0]?.[0]).toBeGreaterThan(before[0]!.points![0]![0])
  expect(read()[1]!.x).toBeGreaterThan(before[1]!.x!)

  // The eraser takes whole shapes and text boxes: sweep across the height of each.
  await window.keyboard.press('Escape')
  await window.keyboard.press('e')
  const moved = read()
  const [, pageHeight] = pageSize()
  const rows = [moved[0]!.points![0]![1], moved[1]!.y! + moved[1]!.size!]
  for (const row of rows) await drag([0.02, row / pageHeight], [0.98, row / pageHeight])
  await expect.poll(() => read().length).toBe(0)
})

test('exports shapes and text to the PDF', async () => {
  const { window, app } = launched
  await pickShape('Ellipse')
  await drag([0.2, 0.2], [0.5, 0.35])
  await window.keyboard.press('t')
  await click(0.25, 0.6)
  await window.keyboard.type('Exported words')
  await window.keyboard.press('Escape')
  await saved(2)

  const out = join(dir, 'out.pdf')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, out)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  await window.getByRole('button', { name: 'Export 1 page', exact: true }).click()
  await expect(window.getByTestId('export-dialog')).toContainText(`Exported to ${out}`)

  const bytes = new Uint8Array(readFileSync(out))
  const doc = await PDFDocument.load(bytes)
  expect(doc.getPageCount()).toBe(1)
  // The text is real text in the file: a standard font used by the page, not an image.
  const fonts = doc.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')
        ? [object.get(PDFName.of('BaseFont'))?.toString()]
        : [],
    )
  expect(fonts).toContain('/Helvetica')
})
