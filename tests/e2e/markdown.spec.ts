import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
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

/** Adds blocks to the first page the way the editor would, without typing them. */
async function seed(blocks: Partial<Block>[]): Promise<void> {
  await launched.window.evaluate((items) => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: never })
      .__vue_app__ as { config: { globalProperties: { $pinia: { _s: Map<string, never> } } } }
    const store = app.config.globalProperties.$pinia._s.get('notebook') as unknown as {
      board: { pages: { id: string }[] }
      addStrokes: (label: string, objects: unknown[]) => void
    }
    const page = store.board.pages[0]!.id
    store.addStrokes(
      'Add Markdown',
      items.map((item, i) => ({ id: `seed-${i}`, type: 'markdown', page, ...item })),
    )
  }, blocks)
}

const DIAGRAM = '```mermaid\ngraph LR\n  A[Start] --> B[End]\n```'
const CODE = '```js\nconst answer = 42\n```'

test('code, LaTeX and mermaid render offline in a block', async () => {
  const { window } = launched
  const violations: string[] = []
  window.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy'))
      violations.push(m.text())
  })
  await seed([
    {
      kind: 'block',
      x: 40,
      y: 40,
      width: 400,
      height: 420,
      fontSize: 12,
      markdown: `# Notes\n\n${CODE}\n\nInline $a^2+b^2=c^2$.\n\n${DIAGRAM}`,
    },
  ])
  const block = window.getByTestId('markdown-block-block')
  await expect(block.locator('.hljs-keyword').first()).toBeVisible()
  await expect(block.locator('.katex').first()).toBeVisible()
  await expect(block.locator('.md-editor-mermaid > svg')).toBeVisible({ timeout: 15000 })
  expect(violations).toEqual([])
})

test('the export draws a formula as vectors and the rest of a block as a picture', async () => {
  const { window, app } = launched
  await seed([
    {
      kind: 'block',
      x: 40,
      y: 40,
      width: 400,
      height: 420,
      fontSize: 12,
      markdown: `# Notes\n\n${CODE}\n\n${DIAGRAM}`,
    },
    {
      kind: 'formula',
      x: 40,
      y: 500,
      width: 120,
      height: 40,
      fontSize: 24,
      markdown: '$$\\frac{a}{b}$$',
    },
  ])
  await expect(
    window.getByTestId('markdown-block-block').locator('.md-editor-mermaid > svg'),
  ).toBeVisible({
    timeout: 15000,
  })
  const out = join(dir, 'blocks.pdf')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, out)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  await window.getByRole('button', { name: /^Export \d+ pages?$/ }).click()
  await expect(window.getByTestId('export-dialog')).toContainText(`Exported to ${out}`, {
    timeout: 30000,
  })
  if (process.env.KEEP_PDF) writeFileSync(process.env.KEEP_PDF, readFileSync(out))
  const pdf = await PDFDocument.load(readFileSync(out))
  const xobjects = pdf.getPages()[0]!.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const pictures = xobjects.keys().filter((key) => key.toString().startsWith('/Md'))
  // One picture, for the block; the formula is drawn with paths and needs none.
  expect(pictures).toHaveLength(1)
  const image = xobjects.lookup(pictures[0]!) as unknown as { dict: PDFDict }
  const width = Number(image.dict.lookup(PDFName.of('Width')))
  expect(width).toBeGreaterThan(1000)
  // Not a blank picture: a diagram, code and text compress to well over a few hundred bytes.
  const size = (image as unknown as { contents: Uint8Array }).contents.length
  expect(size).toBeGreaterThan(8000)
})

test('a Markdown page is a blank page whose block fills it, added and undone as one step', async () => {
  const { window } = launched
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Markdown page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  const objects = await saved(1)
  expect(objects[0]).toMatchObject({ type: 'markdown', kind: 'page', x: 36, y: 36 })
  // One undo step takes back the page and its block together.
  await window.keyboard.press('Control+z')
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await expect.poll(() => read().length).toBe(0)
})
