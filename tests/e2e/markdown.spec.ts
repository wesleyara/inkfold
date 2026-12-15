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

test('the text of a block follows the page zoom', async () => {
  const { window } = launched
  await seed([
    {
      kind: 'block',
      x: 40,
      y: 40,
      width: 400,
      height: 200,
      fontSize: 12,
      markdown: '# Title\n\nSome text.',
    },
  ])
  const paragraph = window.locator('[data-testid="markdown-block-block"] .md-editor-preview p')
  await expect(paragraph).toBeVisible()
  const ratio = async (): Promise<number> =>
    window.evaluate(() => {
      const block = document.querySelector('[data-testid="markdown-block-block"]')!
      const p = block.querySelector('.md-editor-preview p')!
      return parseFloat(getComputedStyle(p).fontSize) / block.getBoundingClientRect().width
    })
  // 12 pt of text in a 400 pt wide block, whatever the zoom.
  expect(await ratio()).toBeCloseTo(12 / 400, 3)
  await window.keyboard.press('Control+=')
  await window.keyboard.press('Control+=')
  await expect.poll(ratio).toBeCloseTo(12 / 400, 3)
})

test('a formula on screen takes the box its export is drawn in', async () => {
  const { window } = launched
  await window.keyboard.press('f')
  await typing()
  await window.keyboard.press('Control+Home')
  await window.keyboard.press('ArrowDown')
  await window.keyboard.type('\\frac{a}{b}+\\sqrt{x}')
  await window.keyboard.press('Escape')
  const formula = window.getByTestId('markdown-block-formula')
  await expect(formula).toBeVisible()
  // Wait for the MathJax-measured box to replace the one the editor opened in.
  await expect.poll(() => read()[0]?.width).not.toBe(180)
  const [box, katex] = await formula.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const k = el.querySelector('.katex-html')!.getBoundingClientRect()
    return [
      [r.width, r.height],
      [k.width, k.height],
    ]
  })
  expect(Math.abs(box![0]! - katex![0]!)).toBeLessThan(3)
  expect(Math.abs(box![1]! - katex![1]!)).toBeLessThan(3)
})

test('a tap with the lasso on ink written over a block selects the ink, not the block', async () => {
  const { window } = launched
  await seed([
    { kind: 'block', x: 40, y: 60, width: 400, height: 300, fontSize: 12, markdown: '# Title' },
  ])
  await expect(window.getByTestId('markdown-block-block')).toBeVisible()
  await window.keyboard.press('p')
  await drag([0.2, 0.3], [0.7, 0.3])
  await expect.poll(() => read().filter((o) => o.type === 'stroke').length).toBe(1)
  await window.keyboard.press('l')
  const p = await at(0.45, 0.3)
  await window.mouse.click(p.x, p.y)
  const selected = await window.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: never })
      .__vue_app__ as { config: { globalProperties: { $pinia: { _s: Map<string, never> } } } }
    const store = app.config.globalProperties.$pinia._s.get('selection') as unknown as {
      objects: { type: string }[]
    }
    return store.objects.map((o) => o.type)
  })
  expect(selected).toEqual(['stroke'])
})

test('a Markdown page block is edited, not selected by the lasso', async () => {
  const { window } = launched
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Markdown page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await window.keyboard.press('l')
  const p = await at(0.5, 0.5)
  await window.mouse.click(p.x, p.y)
  const selection = await window.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: never })
      .__vue_app__ as { config: { globalProperties: { $pinia: { _s: Map<string, never> } } } }
    return (
      app.config.globalProperties.$pinia._s.get('selection') as unknown as { hasSelection: boolean }
    ).hasSelection
  })
  expect(selection).toBe(false)
})

/** The first block's box on screen. */
const blockBox = async () =>
  (await launched.window.getByTestId('markdown-block-block').boundingBox())!

for (const tool of ['l', 'v'] as const) {
  test(`a block is moved and resized right after a click, with ${tool === 'l' ? 'the lasso' : 'the move tool'}`, async () => {
    const { window } = launched
    await seed([
      { kind: 'block', x: 100, y: 100, width: 300, height: 200, fontSize: 12, markdown: '# Title' },
    ])
    await expect(window.getByTestId('markdown-block-block')).toBeVisible()
    await window.keyboard.press(tool)
    const p = await at(0.45, 0.25)
    await window.mouse.click(p.x, p.y)
    // No pause: a click followed at once by a drag is a move, not a double click.
    const before = await blockBox()
    await window.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await window.mouse.down()
    await window.mouse.move(before.x + before.width / 2 + 80, before.y + before.height / 2 + 60, {
      steps: 8,
    })
    await window.mouse.up()
    await expect(window.getByTestId('markdown-editor')).toHaveCount(0)
    await expect.poll(async () => (await blockBox()).x).toBeGreaterThan(before.x + 60)

    const moved = await blockBox()
    await window.mouse.move(moved.x + moved.width, moved.y + moved.height)
    await window.mouse.down()
    // Inwards: growing could hit the page edge, which resizing never crosses.
    await window.mouse.move(moved.x + moved.width - 60, moved.y + moved.height - 40, { steps: 8 })
    await window.mouse.up()
    await expect.poll(async () => (await blockBox()).width).toBeLessThan(moved.width - 40)
  })
}

test('the border of a block is taken off and put back from the toolbar', async () => {
  const { window } = launched
  await seed([
    { kind: 'block', x: 100, y: 100, width: 300, height: 200, fontSize: 12, markdown: '# Title' },
  ])
  const block = window.getByTestId('markdown-block-block')
  await expect(block).toBeVisible()
  const borderWidth = (): Promise<string> =>
    block.evaluate((el) => getComputedStyle(el).borderTopColor)
  const withBorder = await borderWidth()
  await window.keyboard.press('v')
  const p = await at(0.45, 0.25)
  await window.mouse.click(p.x, p.y)
  await window.getByTestId('toggle-block-border').click()
  await expect.poll(borderWidth).toBe('rgba(0, 0, 0, 0)')
  await window.getByTestId('toggle-block-border').click()
  await expect.poll(borderWidth).toBe(withBorder)
})

test('two clicks with the move tool edit a block', async () => {
  const { window } = launched
  await seed([
    { kind: 'block', x: 100, y: 100, width: 300, height: 200, fontSize: 12, markdown: 'first' },
  ])
  await expect(window.getByTestId('markdown-block-block')).toBeVisible()
  await window.keyboard.press('v')
  const p = await at(0.45, 0.25)
  await window.mouse.click(p.x, p.y)
  await window.mouse.click(p.x, p.y)
  await expect(window.getByTestId('markdown-editor')).toBeVisible()
})

test('a block goes up and down the layers with the buttons and with the keys', async () => {
  const { window } = launched
  await seed([
    { kind: 'block', x: 60, y: 60, width: 300, height: 200, fontSize: 12, markdown: 'under' },
    { kind: 'block', x: 100, y: 100, width: 300, height: 200, fontSize: 12, markdown: 'over' },
  ])
  const order = (): Promise<string[]> =>
    window.locator('[data-testid="markdown-block-block"]').allInnerTexts()
  await expect.poll(order).toEqual(['under', 'over'])
  await window.keyboard.press('v')
  // A point only the lower block covers.
  const p = await at(0.13, 0.09)
  await window.mouse.click(p.x, p.y)
  await window.getByTestId('layer-front').click()
  await expect.poll(order).toEqual(['over', 'under'])
  await window.keyboard.press('[')
  await expect.poll(order).toEqual(['under', 'over'])
  await window.keyboard.press(']')
  await expect.poll(order).toEqual(['over', 'under'])
  await window.keyboard.press('Control+z')
  await expect.poll(order).toEqual(['under', 'over'])
})

/** How many pixels of a thumbnail's Markdown layer are painted, and a signature of them. */
async function thumbInk(index: number): Promise<{ painted: number; sum: number }> {
  return launched.window
    .getByTestId('thumbnail')
    .nth(index)
    .locator('canvas[data-layer="markdown"]')
    .evaluate((canvas: HTMLCanvasElement) => {
      if (canvas.width === 0) return { painted: 0, sum: 0 }
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let painted = 0
      let sum = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! > 0) {
          painted++
          sum = (sum + data[i]! * 3 + data[i + 1]! * 5 + data[i + 2]! * 7 + (i % 251)) % 1_000_003
        }
      }
      return { painted, sum }
    })
}

test('the thumbnail shows a block, follows its edits, and is inverted with the dark pages', async () => {
  const { window } = launched
  expect((await thumbInk(0)).painted).toBe(0)

  await window.keyboard.press('b')
  await drag([0.1, 0.1], [0.9, 0.5])
  await typing()
  await window.keyboard.type('# Title\n\nSome text in the block')
  await window.keyboard.press('Escape')
  await expect(window.getByTestId('markdown-block-block').locator('h1')).toHaveText('Title')

  await expect.poll(async () => (await thumbInk(0)).painted).toBeGreaterThan(200)
  const first = await thumbInk(0)

  // Editing the text draws a new picture.
  await window.keyboard.press('l')
  const p = await at(0.5, 0.3)
  await window.mouse.click(p.x, p.y)
  await window.mouse.click(p.x, p.y)
  await typing()
  await window.keyboard.press('Control+End')
  await window.keyboard.type('\n\nMore lines\n\n- one\n- two')
  await window.keyboard.press('Escape')
  await expect.poll(async () => (await thumbInk(0)).sum).not.toBe(first.sum)

  // The dark theme with inverted pages inverts the thumbnail, block included.
  await window.evaluate(() => document.documentElement.classList.add('invert-pages'))
  const filter = await window
    .getByTestId('thumbnail')
    .first()
    .locator('.page-canvas')
    .evaluate((el) => getComputedStyle(el).filter)
  expect(filter).toContain('invert')
})

test('the thumbnail of a Markdown page shows its block', async () => {
  const { window } = launched
  await window.getByTestId('add-page-menu').click()
  await window.getByRole('menuitem', { name: 'Markdown page' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
  await window.keyboard.press('Escape')
  await window.getByTestId('thumbnail').nth(1).click()
  await window.keyboard.press('Escape')
  // Type in the page block so there is something to see.
  await window.keyboard.press('l')
  await window.locator('[data-page-index="1"]').click({ position: { x: 200, y: 120 } })
  await window.locator('[data-page-index="1"]').click({ position: { x: 200, y: 120 } })
  await typing()
  await window.keyboard.type('# Notes\n\nA whole page of Markdown')
  await window.keyboard.press('Escape')
  await expect.poll(async () => (await thumbInk(1)).painted).toBeGreaterThan(40)
  expect((await thumbInk(0)).painted).toBe(0)
})
