import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
})

test.afterEach(async () => {
  await launched.close()
})

/** Bits of `PointerEvent.buttons`. */
const TIP = 1
const RIGHT = 2
const MIDDLE = 4

type Button = 'none' | 'left' | 'right' | 'middle'

/** Sends pen events with any button, which `page.mouse` cannot do. */
async function penOn(window: Page) {
  const session = await window.context().newCDPSession(window)
  return (
    type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
    x: number,
    y: number,
    button: Button,
    buttons: number,
  ) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button,
      buttons,
      clickCount: type === 'mouseMoved' ? 0 : 1,
      pointerType: 'pen',
    })
}

async function choose(window: Page, field: string, option: string): Promise<void> {
  await window.getByRole('combobox', { name: field, exact: true }).click()
  await window.getByRole('option', { name: option, exact: true }).click()
}

async function openPens(window: Page): Promise<void> {
  await window.getByTestId('open-preferences').click()
  await window.getByRole('tab', { name: 'Pens' }).click()
}

async function newPage(window: Page) {
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  const box = (await window.locator('[data-page-index="0"]').boundingBox())!
  return (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + y]
}

const scrollTop = (window: Page): Promise<number> =>
  window.getByTestId('viewer').evaluate((el) => el.scrollTop)

const eraserPressed = (window: Page) => window.getByTestId('ink-toolbar').getByTestId('eraser-size')

/** The only thing left to undo is the blank page: no stroke was drawn. */
async function expectNoStroke(window: Page): Promise<void> {
  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('No pages')
}

test('the pen button that arrives as the middle button moves the page', async () => {
  const { window } = launched
  const at = await newPage(window)
  const pen = await penOn(window)
  await openPens(window)
  await choose(window, 'Side button 2', 'Move the page')
  await window.keyboard.press('Escape')

  const before = await scrollTop(window)
  // Held in the air, without the tip touching.
  await pen('mousePressed', ...at(0.3, 200), 'middle', MIDDLE)
  await pen('mouseMoved', ...at(0.3, 120), 'middle', MIDDLE)
  await pen('mouseMoved', ...at(0.3, 60), 'middle', MIDDLE)
  await pen('mouseReleased', ...at(0.3, 60), 'middle', 0)
  await expect.poll(() => scrollTop(window)).toBeGreaterThan(before)
  await expectNoStroke(window)
})

test('holding a button set to erase keeps the pen as the active tool', async () => {
  const { window } = launched
  const at = await newPage(window)
  const pen = await penOn(window)
  await openPens(window)
  await choose(window, 'Side button 1', 'Erase')
  await window.keyboard.press('Escape')

  await pen('mousePressed', ...at(0.2, 100), 'left', TIP)
  await pen('mouseMoved', ...at(0.6, 100), 'left', TIP)
  await pen('mouseReleased', ...at(0.6, 100), 'left', 0)
  const ink = window.locator('[data-page-index="0"] canvas[data-ink="pen"]')
  await expect.poll(() => ink.evaluate((canvas: HTMLCanvasElement) => canvas.width > 0)).toBe(true)

  // Press the button in the air, then touch and rub the stroke out.
  await pen('mousePressed', ...at(0.4, 60), 'right', RIGHT)
  await pen('mousePressed', ...at(0.4, 60), 'left', RIGHT | TIP)
  await pen('mouseMoved', ...at(0.4, 140), 'left', RIGHT | TIP)
  await pen('mouseReleased', ...at(0.4, 140), 'left', RIGHT)
  await pen('mouseReleased', ...at(0.4, 140), 'right', 0)

  await expect(eraserPressed(window)).toHaveCount(0)
  // Two edits to undo (the stroke and the erasing) before the page itself.
  await window.keyboard.press('Control+Z')
  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('No pages')
})

test('a button set to switch picks the eraser and goes back, and one can zoom', async () => {
  const { window } = launched
  const at = await newPage(window)
  const pen = await penOn(window)
  await openPens(window)
  await choose(window, 'Side button 1', 'Switch between pen and eraser')
  await choose(window, 'Side button 2', 'Zoom (drag up and down)')
  await window.keyboard.press('Escape')

  const click = async () => {
    await pen('mousePressed', ...at(0.5, 100), 'right', RIGHT)
    await pen('mouseReleased', ...at(0.5, 100), 'right', 0)
  }
  await click()
  await expect(eraserPressed(window)).toBeVisible()
  await click()
  await expect(eraserPressed(window)).toHaveCount(0)

  const viewer = window.getByTestId('viewer')
  const zoom = Number(await viewer.getAttribute('data-zoom'))
  await pen('mousePressed', ...at(0.5, 200), 'middle', MIDDLE)
  await pen('mouseMoved', ...at(0.5, 100), 'middle', MIDDLE)
  await pen('mouseReleased', ...at(0.5, 100), 'middle', 0)
  await expect
    .poll(async () => Number(await viewer.getAttribute('data-zoom')))
    .toBeGreaterThan(zoom)
})

test('detects the pen and keeps it after a restart', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkfold-e2e-pen-'))
  try {
    let restarted = await launchApp(userData)
    let { window } = restarted
    await openPens(window)
    await window.getByRole('button', { name: 'Detect my pen' }).click()
    const area = window.getByTestId('pen-test')
    await area.scrollIntoViewIfNeeded()
    const box = (await area.boundingBox())!
    const middle: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
    const pen = await penOn(window)
    for (const [button, bit] of [
      ['middle', MIDDLE],
      ['right', RIGHT],
    ] as const) {
      await pen('mousePressed', ...middle, button, bit)
      await pen('mouseReleased', ...middle, button, 0)
    }
    await window.getByRole('button', { name: 'No more buttons' }).click()
    await window.getByRole('button', { name: 'My pen has no eraser end' }).click()
    await expect(area).toContainText('with 2 side buttons')
    await expect(window.getByTestId('pen-input-eraser')).toHaveCount(0)
    await choose(window, 'Side button 1', 'Undo')
    await restarted.close()

    restarted = await launchApp(userData)
    window = restarted.window
    await openPens(window)
    await expect(window.getByRole('combobox', { name: 'Side button 1' })).toContainText('Undo')
    await expect(window.getByRole('combobox', { name: 'Side button 2' })).toContainText('Erase')
    await expect(window.getByTestId('pen-input-eraser')).toHaveCount(0)
    await restarted.close()
  } finally {
    rmSync(userData, { recursive: true, force: true })
  }
})
