import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-pages-'))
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

async function importPages(file: string, range: string, count: number): Promise<void> {
  const { window } = launched
  await stubOpen([fixture(file)])
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await dialog.getByLabel('Pages', { exact: true }).fill(range)
  await window.getByRole('button', { name: `Import ${count} pages` }).click()
  await expect(dialog).toHaveCount(0)
}

const thumbs = (window: Page) => window.getByTestId('thumbnail')
const thumb = (window: Page, n: number) =>
  window.getByRole('button', { name: `Page ${n}`, exact: true })

/** Page ids in the order the strip shows them. */
async function order(window: Page): Promise<string[]> {
  return thumbs(window).evaluateAll((els) => els.map((el) => el.getAttribute('data-page-id')!))
}

/** Drags `source` with the mouse and drops it just above `target` (before that page). */
async function dragAbove(window: Page, source: Locator, target: Locator): Promise<void> {
  const from = (await source.boundingBox())!
  const to = (await target.boundingBox())!
  await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await window.mouse.down()
  await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 })
  await window.mouse.move(to.x + to.width / 2, to.y + 8, { steps: 8 })
  await expect(window.getByTestId('drop-indicator')).toHaveCount(1)
  await window.mouse.up()
}

test('reorders pages by dragging, and the order survives saving and reopening', async () => {
  const { window, app } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  const [a, b, c] = await order(window)

  await dragAbove(window, thumb(window, 3), thumb(window, 1))
  await expect.poll(() => order(window)).toEqual([c, a, b])
  // the moved page is current and selected
  await expect(thumb(window, 1)).toHaveAttribute('aria-current', 'page')

  const target = join(dir, 'Reordered.inkfold')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, target)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')

  const files = unzipSync(new Uint8Array(readFileSync(target)))
  const board = JSON.parse(strFromU8(files['board.json']!))
  expect(board.pages.map((p: { id: string }) => p.id)).toEqual([c, a, b])
  expect(board.pages.map((p: { sourcePage: number }) => p.sourcePage)).toEqual([3, 1, 2])

  await window.getByRole('button', { name: 'Close notebook' }).click()
  await stubOpen([target])
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(thumbs(window)).toHaveCount(3)
  expect(await order(window)).toEqual([c, a, b])
})

test('drags several selected pages at once', async () => {
  const { window } = launched
  await importPages('sample-c.pdf', '1-5', 5)
  const [p1, p2, p3, p4, p5] = await order(window)

  // Ctrl+click picks pages 1 and 3; Shift+click would pick a range
  await thumb(window, 1).click()
  await thumb(window, 3).click({ modifiers: ['Control'] })
  await expect(thumb(window, 1)).toHaveAttribute('aria-pressed', 'true')
  await expect(thumb(window, 2)).toHaveAttribute('aria-pressed', 'false')
  await expect(thumb(window, 3)).toHaveAttribute('aria-pressed', 'true')

  // (page 5 is below the fold of the strip: dropping there would start the edge scroll)
  await dragAbove(window, thumb(window, 3), thumb(window, 4))
  await expect.poll(() => order(window)).toEqual([p2, p1, p3, p4, p5])

  // one undo puts the whole move back
  await window.keyboard.press('Control+Z')
  await expect.poll(() => order(window)).toEqual([p1, p2, p3, p4, p5])

  await thumb(window, 2).click()
  await thumb(window, 4).click({ modifiers: ['Shift'] })
  for (const n of [2, 3, 4]) {
    await expect(thumb(window, n)).toHaveAttribute('aria-pressed', 'true')
  }
})

test('duplicates, rotates and deletes from the context menu, all undoable', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-2', 2)
  const [a, b] = await order(window)

  await thumb(window, 1).click({ button: 'right' })
  await window.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  const [, copy] = await order(window)
  expect(copy).not.toBe(a)
  expect(await order(window)).toEqual([a, copy, b])

  // rotating turns the page box: portrait becomes landscape
  const page = window.locator('[data-page-index="1"]')
  const portrait = (await page.boundingBox())!
  expect(portrait.height).toBeGreaterThan(portrait.width)
  await thumb(window, 2).click({ button: 'right' })
  await window.getByRole('menuitem', { name: 'Rotate clockwise' }).click()
  await expect
    .poll(async () => {
      const box = (await page.boundingBox())!
      return box.width > box.height
    })
    .toBe(true)
  await expect(window.locator('[data-page-index="1"] [data-rendered="true"]')).toHaveCount(1)

  await thumb(window, 2).click({ button: 'right' })
  await window.getByRole('menuitem', { name: 'Delete page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  expect(await order(window)).toEqual([a, b])

  // undo from the header and the keyboard, redo with Ctrl+Shift+Z
  await window.getByRole('button', { name: 'Undo' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  await window.keyboard.press('Control+Z')
  await expect
    .poll(async () => {
      const box = (await page.boundingBox())!
      return box.height > box.width
    })
    .toBe(true)
  await window.keyboard.press('Control+Z')
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await window.keyboard.press('Control+Shift+Z')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
})

test('keyboard: Alt+arrows move pages, Delete removes them, shortcuts duplicate and rotate', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  const [a, b, c] = await order(window)

  await thumb(window, 1).click()
  await window.keyboard.press('Alt+ArrowDown')
  await expect.poll(() => order(window)).toEqual([b, a, c])
  await expect(thumb(window, 2)).toBeFocused()

  await window.keyboard.press('Control+D')
  await expect(window.getByTestId('page-count')).toHaveText('4 pages')
  await window.keyboard.press('Control+]')
  await expect
    .poll(async () => {
      const box = (await window.locator('[data-page-index="2"]').boundingBox())!
      return box.width > box.height
    })
    .toBe(true)

  await thumb(window, 3).focus()
  await window.keyboard.press('Delete')
  await expect(window.getByTestId('page-count')).toHaveText('3 pages')
  expect(await order(window)).toEqual([b, a, c])
})
