import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

interface Stroke {
  id: string
  page: string
  color: string
  width: number
  points: [number, number, number][]
}

let launched: LaunchedApp
let dir: string
let file: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-lasso-'))
  file = join(dir, 'Lasso.inkfold')
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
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

async function path(...points: [number, number][]): Promise<void> {
  const { window } = launched
  const [first, ...rest] = await Promise.all(points.map((p) => at(...p)))
  await window.mouse.move(first!.x, first!.y)
  await window.mouse.down()
  for (const point of rest) await window.mouse.move(point.x, point.y, { steps: 8 })
  await window.mouse.up()
}

const read = (): Stroke[] =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!)).objects

/** Waits for the autosave until the file's strokes pass `check`. */
async function saved(check: (strokes: Stroke[]) => unknown, expected: unknown): Promise<Stroke[]> {
  await expect.poll(() => check(read())).toEqual(expected)
  return read()
}

const count = (strokes: Stroke[]): number => strokes.length
const box = () => launched.window.getByTestId('selection-box')

/** Draws one horizontal line and picks up the lasso. */
async function drawAndArm(): Promise<Stroke> {
  await path([0.3, 0.2], [0.5, 0.2])
  const [stroke] = await saved(count, 1)
  await launched.window.keyboard.press('l')
  return stroke!
}

const around: [number, number][] = [
  [0.2, 0.15],
  [0.6, 0.15],
  [0.6, 0.25],
  [0.2, 0.25],
]

test('selects with the lasso, moves, resizes and recolors, all undoable', async () => {
  const { window } = launched
  const drawn = await drawAndArm()
  await path(...around)
  await expect(box()).toBeVisible()

  await path([0.4, 0.2], [0.4, 0.3])
  let [stroke] = await saved((s) => s[0]!.points[0]![1] > drawn.points[0]![1] + 50, true)
  expect(stroke!.id).toBe(drawn.id)
  expect(stroke!.points[0]![0]).toBeCloseTo(drawn.points[0]![0], 0)

  // The right handle stretches the line.
  const selected = (await box().boundingBox())!
  const middle = selected.y + selected.height / 2
  await window.mouse.move(selected.x + selected.width, middle)
  await window.mouse.down()
  await window.mouse.move(selected.x + selected.width * 2, middle, { steps: 8 })
  await window.mouse.up()
  const length = (s: Stroke): number => s.points.at(-1)![0] - s.points[0]![0]
  await saved((s) => length(s[0]!) > length(drawn) * 1.5, true)

  await window.getByRole('button', { name: 'Vermilion' }).click()
  await saved((s) => s[0]!.color, '#c0392b')

  for (let i = 0; i < 3; i += 1) await window.keyboard.press('Control+Z')
  ;[stroke] = await saved((s) => s[0]!.points, drawn.points)
  expect(stroke!.color).toBe(drawn.color)
})

test('copies to another page and deletes the selection', async () => {
  const { window } = launched
  const drawn = await drawAndArm()
  await path(...around)
  await window.keyboard.press('Control+C')
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-testid="viewer-page"]')).toHaveCount(2)
  await window.keyboard.press('End')
  await window.keyboard.press('Control+V')
  const strokes = await saved(count, 2)
  expect(strokes[1]!.page).not.toBe(drawn.page)
  expect(strokes[1]!.points).toEqual(drawn.points)

  await expect(box()).toBeVisible()
  await window.keyboard.press('Delete')
  await saved(count, 1)
  await expect(box()).toHaveCount(0)
})

test('selects with a rectangle or a tap, and Escape drops it', async () => {
  const { window } = launched
  await drawAndArm()
  await window.keyboard.press('Shift+L')
  await path([0.2, 0.15], [0.6, 0.25])
  await expect(box()).toBeVisible()
  await window.keyboard.press('Escape')
  await expect(box()).toHaveCount(0)

  await path([0.4, 0.2])
  await expect(box()).toBeVisible()
  await path([0.8, 0.35])
  await expect(box()).toHaveCount(0)
  await saved(count, 1)
})

test('grabs the whole frame, also on a turned page', async () => {
  const { window } = launched
  await window.keyboard.press('Control+]')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  const drawn = await drawAndArm()
  await path(...around)

  const frame = (await box().boundingBox())!
  // Level on screen, as it was drawn.
  expect(frame.width).toBeGreaterThan(frame.height * 5)
  // Inside the frame, off the line and away from the handles.
  const from = { x: frame.x + frame.width * 0.25, y: frame.y + 1 }
  await window.mouse.move(from.x, from.y)
  await window.mouse.down()
  await window.mouse.move(from.x, from.y + 80, { steps: 8 })
  await window.mouse.up()
  // Down on screen is along the page's own x axis once it is turned 90°.
  const [stroke] = await saved((s) => s[0]!.points[0]![0] > drawn.points[0]![0] + 20, true)
  expect(stroke!.points[0]![1]).toBeCloseTo(drawn.points[0]![1], 0)
  const moved = (await box().boundingBox())!
  expect(moved.y - frame.y).toBeCloseTo(80, -1)
  expect(moved.x).toBeCloseTo(frame.x, -1)
})
