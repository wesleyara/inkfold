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

async function choose(window: Page, field: string, option: string): Promise<void> {
  await window.getByRole('combobox', { name: field }).click()
  await window.getByRole('option', { name: option, exact: true }).click()
}

async function newPage(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
}

/** Drags across the first page with a mouse button. */
async function drag(window: Page, button: 'left' | 'right' = 'left'): Promise<void> {
  const box = (await window.locator('[data-page-index="0"]').boundingBox())!
  await window.mouse.move(box.x + box.width * 0.2, box.y + 150)
  await window.mouse.down({ button })
  await window.mouse.move(box.x + box.width * 0.6, box.y + 50, { steps: 8 })
  await window.mouse.up({ button })
}

const scrollTop = (window: Page): Promise<number> =>
  window.getByTestId('viewer').evaluate((el) => el.scrollTop)

/** The only thing left to undo is the blank page: no stroke was drawn. */
async function expectNoStroke(window: Page): Promise<void> {
  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('No pages')
}

test('the mouse moves the page instead of drawing with "Mouse navigates"', async () => {
  const { window } = launched
  await window.keyboard.press('Control+,')
  await window.getByRole('tab', { name: 'Input' }).click()
  await window.getByRole('button', { name: 'Mouse navigates' }).click()
  await window.keyboard.press('Escape')
  await newPage(window)

  const before = await scrollTop(window)
  await drag(window)
  expect(await scrollTop(window)).toBeGreaterThan(before)
  await expectNoStroke(window)
})

test('the right button moves the page by default and leaves no trace', async () => {
  const { window } = launched
  await newPage(window)
  const before = await scrollTop(window)
  await drag(window, 'right')
  expect(await scrollTop(window)).toBeGreaterThan(before)
  await expectNoStroke(window)
})

/** Sets touch to draw and returns a way to send fingers over the first page. */
async function fingerDrawing(window: Page) {
  await window.getByTestId('open-preferences').click()
  await window.getByRole('tab', { name: 'Input' }).click()
  await choose(window, 'Touch', 'Draw with the active tool')
  await window.keyboard.press('Escape')
  await newPage(window)

  const session = await window.context().newCDPSession(window)
  const box = (await window.locator('[data-page-index="0"]').boundingBox())!
  const finger = (id: number, x: number) => ({ id, x: box.x + box.width * x, y: box.y + 100 })
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: object[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as never })
  return { finger, touch }
}

test('a finger draws when asked to', async () => {
  const { window } = launched
  const { finger, touch } = await fingerDrawing(window)
  await touch('touchStart', finger(1, 0.2))
  await touch('touchMove', finger(1, 0.4))
  await touch('touchMove', finger(1, 0.6))
  await touch('touchEnd')
  const ink = window.locator('[data-page-index="0"] canvas[data-ink="pen"]')
  await expect.poll(() => ink.evaluate((canvas: HTMLCanvasElement) => canvas.width > 0)).toBe(true)
})

test('a second finger turns the stroke into a pinch that leaves no ink and zooms', async () => {
  const { window } = launched
  const { finger, touch } = await fingerDrawing(window)
  const viewer = window.getByTestId('viewer')
  const zoom = Number(await viewer.getAttribute('data-zoom'))

  await touch('touchStart', finger(1, 0.3))
  await touch('touchMove', finger(1, 0.4))
  await touch('touchStart', finger(1, 0.4), finger(2, 0.6))
  await touch('touchMove', finger(1, 0.3), finger(2, 0.7))
  await touch('touchMove', finger(1, 0.2), finger(2, 0.8))
  await touch('touchEnd')

  await expect
    .poll(async () => Number(await viewer.getAttribute('data-zoom')))
    .toBeGreaterThan(zoom)
  await expectNoStroke(window)
})

test('closing the preferences leaves no tooltip on the button', async () => {
  const { window } = launched
  const button = window.getByTestId('open-preferences')
  const tooltip = window.getByRole('tooltip')

  for (const close of ['Escape', 'button'] as const) {
    await button.click()
    const dialog = window.getByRole('dialog')
    await expect(dialog).toBeVisible()
    if (close === 'Escape') await window.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(button).toBeFocused()
    await expect(tooltip).toHaveCount(0)
  }

  // keyboard navigation still shows it
  await window.keyboard.press('Shift+Tab')
  await window.keyboard.press('Tab')
  await expect(tooltip).toContainText('Preferences')
})

test('lists the keyboard shortcuts', async () => {
  const { window } = launched
  await window.getByTestId('open-preferences').click()
  await window.getByRole('tab', { name: 'Shortcuts' }).click()
  await expect(window.getByRole('dialog')).toContainText('Open preferences')
  await expect(window.getByRole('dialog').getByLabel('Ctrl+Shift+Z')).toBeVisible()
})

test('keeps theme, inversion, input and language after a restart', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkfold-e2e-prefs-'))
  try {
    let restarted = await launchApp(userData)
    let { window } = restarted
    await window.getByTestId('open-preferences').click()
    await choose(window, 'Theme', 'Dark')
    await window.getByTestId('invert-pages').click()
    await window.getByRole('tab', { name: 'Input' }).click()
    await choose(window, 'Touch', 'Draw with the active tool')
    await window.getByRole('tab', { name: 'Appearance' }).click()
    await choose(window, 'Language', 'Português (Brasil)')
    await expect(window.getByRole('dialog')).toContainText('Aparência')
    await restarted.close()

    restarted = await launchApp(userData)
    window = restarted.window
    await expect(window.locator('html')).toHaveClass(/dark/)
    await expect(window.locator('html')).toHaveClass(/invert-pages/)
    await window.getByTestId('open-preferences').click()
    await expect(window.getByRole('combobox', { name: 'Idioma' })).toContainText('Português')
    await window.getByRole('tab', { name: 'Entrada' }).click()
    await expect(window.getByRole('combobox', { name: 'Toque' })).toContainText('Desenhar')
    await restarted.close()
  } finally {
    rmSync(userData, { recursive: true, force: true })
  }
})
