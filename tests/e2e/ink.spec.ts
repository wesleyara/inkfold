import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

interface Stroke {
  tool: string
  color: string
  width: number
  points: [number, number, number][]
}

let launched: LaunchedApp
let dir: string
let file: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-ink-'))
  file = join(dir, 'Ink.inkfold')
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

async function drag(from: [number, number], to: [number, number]): Promise<void> {
  const { window } = launched
  const a = await at(...from)
  const b = await at(...to)
  await window.mouse.move(a.x, a.y)
  await window.mouse.down()
  await window.mouse.move(b.x, b.y, { steps: 8 })
  await window.mouse.up()
}

/** Strokes in the file, once the autosave has caught up with `count` of them. */
async function saved(count: number): Promise<Stroke[]> {
  const read = (): Stroke[] =>
    JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!)).objects
  await expect.poll(() => read().length).toBe(count)
  return read()
}

/** Whether any pixel of a committed ink layer is painted. */
const painted = (tool: 'pen' | 'highlighter'): Promise<boolean> =>
  launched.window
    .locator(`[data-page-index="0"] canvas[data-ink="${tool}"]`)
    .evaluate((canvas: HTMLCanvasElement) => {
      if (canvas.width === 0) return false
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      return pixels.some((value, i) => i % 4 === 3 && value > 0)
    })

test('draws with the pen and the highlighter, with undo and redo', async () => {
  const { window } = launched
  await drag([0.2, 0.2], [0.6, 0.2])
  let strokes = await saved(1)
  expect(strokes[0]).toMatchObject({ tool: 'pen', color: '#2c55c9', width: 2.4 })
  // A mouse reports no pressure.
  expect(strokes[0]!.points.every((p) => p[2] === 0.5)).toBe(true)
  // A4 page in points: 20% of 595 across.
  expect(strokes[0]!.points[0]![0]).toBeGreaterThan(110)
  expect(strokes[0]!.points[0]![0]).toBeLessThan(128)
  await expect.poll(() => painted('pen')).toBe(true)

  await window.keyboard.press('h')
  await drag([0.2, 0.3], [0.6, 0.3])
  strokes = await saved(2)
  expect(strokes[1]).toMatchObject({ tool: 'highlighter', color: '#ffe0668c', width: 14 })
  await expect.poll(() => painted('highlighter')).toBe(true)

  await window.keyboard.press('Control+Z')
  await window.keyboard.press('Control+Z')
  await saved(0)
  await expect.poll(() => painted('pen')).toBe(false)
  await window.keyboard.press('Control+Shift+Z')
  await saved(1)
})

test('draws only where the pen has been, not where it is predicted to go', async () => {
  const { window } = launched
  const from = await at(0.2, 0.25)
  const to = await at(0.4, 0.25)
  const guess = await at(0.4, 0.4)
  await window.mouse.move(from.x, from.y)
  await window.mouse.down()
  await window.mouse.move(to.x, to.y, { steps: 4 })
  const layer = window.locator('[data-page-index="0"] [data-testid="ink-layer"]')
  // The browser guesses a turn that the pen never makes.
  await layer.evaluate(
    (canvas, { to, guess }) => {
      const move = (at: { x: number; y: number }, predictedEvents: PointerEvent[] = []) =>
        new PointerEvent('pointermove', {
          pointerId: 1,
          pointerType: 'mouse',
          buttons: 1,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          predictedEvents,
        })
      canvas.dispatchEvent(move(to, [move(guess)]))
    },
    { to, guess },
  )
  /** Whether the live canvas has ink in the horizontal band between two heights of the window. */
  const inkBetween = (top: number, bottom: number): Promise<boolean> =>
    layer.evaluate(
      (canvas: HTMLCanvasElement, { top, bottom }) => {
        const box = canvas.getBoundingClientRect()
        const scale = canvas.height / box.height
        const { data } = canvas
          .getContext('2d')!
          .getImageData(0, (top - box.top) * scale, canvas.width, (bottom - top) * scale)
        return data.some((value, i) => i % 4 === 3 && value > 0)
      },
      { top, bottom },
    )
  expect(await inkBetween(from.y - 4, from.y + 4)).toBe(true)
  expect(await inkBetween(from.y + 12, guess.y)).toBe(false)
  await window.mouse.up()
})

test('keeps the pressure of a pen', async () => {
  const { window } = launched
  const session = await window.context().newCDPSession(window)
  const send = async (type: string, x: number, force: number): Promise<void> => {
    await session.send('Input.dispatchMouseEvent', {
      type: type as 'mouseMoved',
      ...(await at(x, 0.4)),
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      pointerType: 'pen',
      force,
    })
  }
  await send('mousePressed', 0.2, 0.2)
  await send('mouseMoved', 0.4, 0.6)
  await send('mouseMoved', 0.6, 1)
  await send('mouseReleased', 0.6, 0)
  const [stroke] = await saved(1)
  const pressures = stroke!.points.map((p) => p[2])
  expect(Math.min(...pressures)).toBeCloseTo(0.2, 1)
  expect(Math.max(...pressures)).toBeCloseTo(1, 1)
})

test('erases part of a stroke or the whole of it', async () => {
  const { window } = launched
  await drag([0.2, 0.25], [0.8, 0.25])
  await saved(1)

  await window.keyboard.press('e')
  await window.getByRole('button', { name: 'Tool options' }).click()
  await window.getByRole('radio', { name: 'Area' }).click()
  await window.keyboard.press('Escape')
  await drag([0.5, 0.2], [0.5, 0.3])
  await saved(2)
  await window.keyboard.press('Control+Z')
  await saved(1)

  await window.getByRole('button', { name: 'Tool options' }).click()
  await window.getByRole('radio', { name: 'Whole strokes' }).click()
  await window.keyboard.press('Escape')
  await drag([0.5, 0.2], [0.5, 0.3])
  await saved(0)
  await expect.poll(() => painted('pen')).toBe(false)
})

test('does not draw with the hand tool or while Space pans', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'Pan' }).click()
  await drag([0.2, 0.25], [0.8, 0.25])
  await window.keyboard.press('p')
  await window.getByTestId('viewer').focus()
  await window.keyboard.down('Space')
  await drag([0.2, 0.25], [0.8, 0.25])
  await window.keyboard.up('Space')
  await expect(window.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await window.keyboard.press('Control+Z')
  // The only thing to undo was the blank page.
  await expect(window.getByTestId('page-count')).toHaveText('No pages')
})
