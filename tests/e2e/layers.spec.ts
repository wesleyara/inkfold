import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

interface Saved {
  pages: { layers?: { id: string; hidden?: boolean; locked?: boolean }[] }[]
  objects: { layer?: string }[]
}

let launched: LaunchedApp
let dir: string
let file: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-layers-'))
  file = join(dir, 'Layers.inkfold')
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  await window.getByTestId('toggle-layers').click()
  // The panel narrows the page: draw only once it has settled.
  await expect(window.getByTestId('layers-panel')).toBeVisible()
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A horizontal line across the first page, at height `y` (a fraction of the page). */
async function line(y: number): Promise<void> {
  const { window } = launched
  const box = (await window.locator('[data-page-index="0"]').boundingBox())!
  await window.mouse.move(box.x + box.width * 0.3, box.y + box.height * y)
  await window.mouse.down()
  await window.mouse.move(box.x + box.width * 0.6, box.y + box.height * y, { steps: 8 })
  await window.mouse.up()
}

const read = (): Saved =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!))

/** Whether the pen ink canvas of an element has anything on it. */
const inked = (selector: string): Promise<boolean> =>
  launched.window.evaluate((query) => {
    const canvas = document.querySelector<HTMLCanvasElement>(`${query} canvas[data-ink="pen"]`)
    if (!canvas || canvas.width === 0) return false
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    return data.some((value, i) => i % 4 === 3 && value > 0)
  }, selector)

test('a hidden layer leaves the page and the thumbnail; a locked one is not erased', async () => {
  const { window } = launched
  await line(0.2)
  await expect.poll(() => read().objects.length).toBe(1)
  const rows = window.getByTestId('layer-row')

  await window.getByRole('button', { name: 'Add layer' }).click()
  await expect(rows).toHaveCount(2)
  await line(0.4)
  await expect.poll(() => read().objects.map((o) => o.layer)).toEqual([undefined, 'layer-2'])

  // Hide both: nothing is left on the page or in the strip.
  await rows.nth(0).getByTestId('layer-visibility').click()
  await rows.nth(1).getByTestId('layer-visibility').click()
  await expect.poll(() => inked('[data-page-index="0"]')).toBe(false)
  await expect.poll(() => inked('.thumbs')).toBe(false)
  await rows.nth(0).getByTestId('layer-visibility').click()
  await rows.nth(1).getByTestId('layer-visibility').click()
  await expect.poll(() => inked('[data-page-index="0"]')).toBe(true)
  await expect.poll(() => inked('.thumbs')).toBe(true)

  // Lock the bottom layer and go to it: the eraser passes over its ink.
  await rows.nth(1).getByTestId('layer-lock').click()
  await window.keyboard.press('Control+PageDown')
  await window.keyboard.press('e')
  await line(0.2)
  await line(0.3)
  await expect.poll(() => read().pages[0]!.layers?.[0]?.locked).toBe(true)
  expect(read().objects).toHaveLength(2)

  // Unlocked, the same pass erases it.
  await rows.nth(1).getByTestId('layer-lock').click()
  await line(0.2)
  await expect.poll(() => read().objects.map((o) => o.layer)).toEqual(['layer-2'])
})
