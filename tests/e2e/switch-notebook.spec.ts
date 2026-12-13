import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-switch-'))
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const board = {
  schemaVersion: 1,
  sources: [],
  pages: [],
  objects: [],
  tags: [],
  preferences: {},
}

function writeNotebook(name: string): string {
  const path = join(dir, `${name}.inkfold`)
  writeFileSync(path, zipSync({ 'board.json': strToU8(JSON.stringify(board)) }))
  return path
}

const savedPages = (path: string): unknown[] => {
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  return JSON.parse(strFromU8(files['board.json']!)).pages
}

const pickFile = (path: string): Promise<void> =>
  launched.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, path)

const heading = (name: string) => launched.window.getByRole('heading', { name })
const pageCount = () => launched.window.getByTestId('page-count')
const prompt = () => launched.window.getByRole('dialog', { name: 'Save changes before closing?' })

async function openSaved(name: string): Promise<string> {
  const path = writeNotebook(name)
  await pickFile(path)
  await launched.window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(heading(name)).toBeVisible()
  return path
}

async function addPage(): Promise<void> {
  await launched.window.keyboard.press('Control+Shift+N')
  await expect(launched.window.getByTestId('save-status')).toHaveText('Unsaved changes')
}

async function newNotebookWithPage(): Promise<void> {
  await launched.window.getByRole('button', { name: 'New notebook' }).click()
  await addPage()
}

test('a new notebook right after an edit keeps the edit of a saved one', async () => {
  const path = await openSaved('Notes')
  await addPage()
  await launched.window.keyboard.press('Control+N')
  await expect(heading('Untitled notebook')).toBeVisible()
  expect(savedPages(path)).toHaveLength(1)
})

test('opening another notebook right after an edit keeps the edit', async () => {
  const path = await openSaved('Notes')
  const other = writeNotebook('Other')
  await addPage()
  await pickFile(other)
  await launched.window.keyboard.press('Control+O')
  await expect(heading('Other')).toBeVisible()
  expect(savedPages(path)).toHaveLength(1)
})

for (const [how, leave] of [
  ['Ctrl+N', () => launched.window.keyboard.press('Control+N')],
  ['Ctrl+O', () => launched.window.keyboard.press('Control+O')],
  [
    'the close button',
    () => launched.window.getByRole('button', { name: 'Close notebook' }).click(),
  ],
] as const) {
  test(`${how} asks before dropping a never-saved notebook`, async () => {
    const other = writeNotebook('Other')
    await newNotebookWithPage()
    await pickFile(other)

    await leave()
    await expect(prompt()).toBeVisible()
    await prompt().getByRole('button', { name: 'Cancel' }).click()
    await expect(prompt()).toBeHidden()
    await expect(pageCount()).toHaveText('1 page')

    await leave()
    await prompt().getByRole('button', { name: "Don't save" }).click()
    if (how === 'Ctrl+N') await expect(pageCount()).toHaveText('No pages')
    else if (how === 'Ctrl+O') await expect(heading('Other')).toBeVisible()
    else await expect(heading('Recent notebooks')).toBeVisible()
  })
}

test('reloading the window does not drop unsaved changes', async () => {
  await newNotebookWithPage()
  // Resolves when the page refuses to unload. Only listening keeps Electron's default of
  // cancelling the reload.
  await launched.app.evaluate(
    ({ BrowserWindow }) =>
      new Promise<void>((resolve) => {
        const contents = BrowserWindow.getAllWindows()[0]!.webContents
        contents.once('will-prevent-unload', () => resolve())
        contents.reload()
      }),
  )
  await expect(pageCount()).toHaveText('1 page')
})
