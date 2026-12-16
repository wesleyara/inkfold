import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { fixture, launchApp, type LaunchedApp } from './app'
import { penOn, TIP } from './pointer'

let launched: LaunchedApp
let dir: string
let file: string

/** Position of each link on page 1 of the fixture, top to bottom. */
const LINK = { page3: 0, appendix: 1, page4: 2, web: 3, mail: 4, file: 5 } as const

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-links-'))
  file = join(dir, 'Links.inkfold')
  const { window, app } = launched
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  await window.getByRole('button', { name: 'New notebook' }).click()
  await app.evaluate(
    ({ dialog }, { pdf, target }) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [pdf] })) as never
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
    },
    { pdf: fixture('links.pdf'), target: file },
  )
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const importer = window.getByTestId('import-dialog')
  // Page 4 is left out: one of the links leads to it.
  await importer.getByLabel('Pages', { exact: true }).fill('1-3, 5')
  await window.getByRole('button', { name: /^Import \d/ }).click()
  await expect(importer).toBeHidden()
  await expect(links()).toHaveCount(6)
  // Every link on screen, none under the floating toolbar.
  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: 'Fit page' }).click()
  await expect(window.getByRole('menu')).toHaveCount(0)
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const links = () => launched.window.locator('[data-page-index="0"]').getByTestId('page-link')
const currentThumb = () => launched.window.locator('[data-testid="thumbnail"][aria-current="page"]')
const opened = (): Promise<string[]> =>
  launched.app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)

/** The middle of a link; the links take no pointer events, so tests click by position. */
async function middle(index: number): Promise<{ x: number; y: number }> {
  const box = (await links().nth(index).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function clickLink(index: number): Promise<void> {
  const { x, y } = await middle(index)
  await launched.window.mouse.click(x, y)
}

/** Back to the first page. */
async function home(): Promise<void> {
  await launched.window.getByTestId('viewer').focus()
  await launched.window.keyboard.press('Home')
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '0')
  await expect(links().first()).toBeInViewport()
}

test('follows internal links with the hand tool, also after saving and reopening', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'Pan', exact: true }).click()

  const { x, y } = await middle(LINK.page3)
  await window.mouse.move(x, y)
  await expect(window.getByTestId('link-tooltip')).toHaveText('Go to page 3')
  await window.mouse.click(x, y)
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '2')

  await home()
  await clickLink(LINK.page4)
  await expect(window.getByTestId('link-notice')).toHaveText('This page is not in the notebook')

  await window.keyboard.press('Control+S')
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as never
  }, file)
  await window.keyboard.press('Control+O')
  await expect(links()).toHaveCount(6)
  await home()

  // A named destination, which the compacted PDF in the file has no name for.
  await clickLink(LINK.appendix)
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '3')
})

test('asks before opening a web link and never opens other schemes', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'Pan', exact: true }).click()

  await clickLink(LINK.web)
  await expect(window.getByTestId('external-url')).toHaveText('https://example.com/docs')
  await window.getByRole('button', { name: 'Cancel' }).click()
  await expect(window.getByRole('dialog')).toHaveCount(0)
  expect(await opened()).toEqual([])

  await clickLink(LINK.mail)
  await window.getByRole('button', { name: 'Open link' }).click()
  await expect.poll(opened).toEqual(['mailto:someone@example.com'])
  await expect(window.getByRole('dialog')).toHaveCount(0)

  await clickLink(LINK.file)
  await expect(window.getByTestId('link-notice')).toHaveText('This kind of link cannot be opened')
  await expect(window.getByRole('dialog')).toHaveCount(0)

  // The main process checks the scheme itself.
  const refused = await window.evaluate(() =>
    (window as unknown as { api: { openExternal(url: string): Promise<void> } }).api
      .openExternal('file:///etc/hostname')
      .then(
        () => false,
        () => true,
      ),
  )
  expect(refused).toBe(true)
  expect(await opened()).toEqual(['mailto:someone@example.com'])
})

test('draws over a link, and follows it with Ctrl+click without drawing', async () => {
  const { window } = launched
  const status = window.getByTestId('save-status')
  await window.keyboard.press('Control+S')
  await expect(status).toHaveText('All changes saved')

  const { x, y } = await middle(LINK.page3)
  const pen = await penOn(window)
  await pen('mousePressed', x, y, 'left', TIP, 0.5)
  await pen('mouseMoved', x + 3, y + 1, 'left', TIP, 0.5)
  await pen('mouseReleased', x + 3, y + 1, 'left', 0)
  const undo = window.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeEnabled()
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '0')
  await undo.click()
  await expect(window.getByRole('button', { name: 'Redo' })).toBeEnabled()

  await window.keyboard.down('Control')
  await window.mouse.click(x, y)
  await window.keyboard.up('Control')
  await expect(currentThumb()).toHaveAttribute('data-thumb-index', '2')
  // Nothing was drawn: the undone stroke can still be redone.
  await expect(window.getByRole('button', { name: 'Redo' })).toBeEnabled()
})
