import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

interface Block {
  id: string
  type: string
  kind?: string
  markdown?: string
  x?: number
  y?: number
  width?: number
  height?: number
  fontSize?: number
}

let launched: LaunchedApp
let dir: string
let file: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-markdown-'))
  file = join(dir, 'Markdown.inkfold')
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, file)
  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: 'Fit page' }).click()
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

async function at(x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await launched.window.locator('[data-page-index="0"]').boundingBox())!
  return { x: box.x + box.width * x, y: box.y + box.height * y }
}

async function drag(from: [number, number], to: [number, number]): Promise<void> {
  const { window } = launched
  const [a, b] = await Promise.all([at(...from), at(...to)])
  await window.mouse.move(a.x, a.y)
  await window.mouse.down()
  await window.mouse.move(b.x, b.y, { steps: 8 })
  await window.mouse.up()
}

/** The editor loads on first use: type only once the cursor is in it. */
async function typing(): Promise<void> {
  const { window } = launched
  await expect(window.getByTestId('markdown-editor')).toBeVisible()
  await expect(window.locator('.cm-content')).toBeFocused()
}

const read = (): Block[] =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['board.json']!)).objects

async function saved(count: number): Promise<Block[]> {
  await expect.poll(() => read().length).toBe(count)
  return read()
}

test('a block is drawn, typed into and shown rendered, with code, LaTeX and ink over it', async () => {
  const { window } = launched
  const editor = window.getByTestId('markdown-editor')
  await window.keyboard.press('b')
  await drag([0.15, 0.15], [0.85, 0.45])
  await typing()
  await window.keyboard.type('# Title\n\nEuler: $$e^{i\\pi}+1=0$$\n\n')
  await window.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)

  const block = window.getByTestId('markdown-block-block')
  await expect(block.locator('h1')).toHaveText('Title')
  // KaTeX draws the formula with its own fonts, which are bundled: no network is involved.
  await expect(block.locator('.katex').first()).toBeVisible()
  const [saved1] = await saved(1)
  expect(saved1).toMatchObject({ type: 'markdown', kind: 'block' })
  expect(saved1!.markdown).toContain('$$e^{i\\pi}+1=0$$')

  // The blocks sit under the ink canvases, so ink written on a block stays visible.
  const inkIsAbove = await window.evaluate(() => {
    const blocks = document.querySelector('.md-blocks')!
    const ink = document.querySelector('[data-testid="viewer-page"] [data-ink="pen"]')!
    return Boolean(blocks.compareDocumentPosition(ink) & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  expect(inkIsAbove).toBe(true)
})

test('two clicks with the lasso edit a block again, and Escape saves the change as one step', async () => {
  const { window } = launched
  await window.keyboard.press('b')
  await drag([0.15, 0.15], [0.85, 0.4])
  await typing()
  await window.keyboard.type('first')
  await window.keyboard.press('Escape')
  await saved(1)

  await window.keyboard.press('l')
  const p = await at(0.5, 0.25)
  await window.mouse.click(p.x, p.y)
  await window.mouse.click(p.x, p.y)
  await typing()
  await window.keyboard.press('End')
  await window.keyboard.type(' second')
  await window.keyboard.press('Escape')
  await expect.poll(() => read()[0]!.markdown).toBe('first second')

  await window.keyboard.press('Control+z')
  await expect.poll(() => read()[0]!.markdown).toBe('first')
})

test('the Formula shortcut makes a borderless block sized to its formula', async () => {
  const { window } = launched
  await window.keyboard.press('f')
  await typing()
  // The cursor starts on the first line of "$$\n\n$$": go to the empty middle line.
  await window.keyboard.press('Control+Home')
  await window.keyboard.press('ArrowDown')
  await window.keyboard.type('\\frac{a}{b}')
  await window.keyboard.press('Escape')

  const [formula] = await saved(1)
  expect(formula).toMatchObject({ kind: 'formula' })
  expect(formula!.markdown).toContain('\\frac{a}{b}')
  // Sized by the formula (MathJax), not the 180 x 64 box it opened in.
  await expect.poll(() => read()[0]!.width).not.toBe(180)
  expect(read()[0]!.width).toBeGreaterThan(5)
})

test('an empty block is not kept', async () => {
  const { window } = launched
  await window.keyboard.press('b')
  await drag([0.2, 0.2], [0.6, 0.4])
  await typing()
  await window.keyboard.press('Escape')
  await expect(window.getByTestId('markdown-editor')).toHaveCount(0)
  expect(read()).toHaveLength(0)
})
