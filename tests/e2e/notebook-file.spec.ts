import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-files-'))
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const pdf = new Uint8Array(readFileSync(fixture('sample-a.pdf')))
const hash = createHash('sha256').update(pdf).digest('hex')

/** A notebook with a PDF page, a rotated blank page and strokes on both. */
const board = {
  schemaVersion: 1,
  sources: [{ id: 'src-1', hash, name: 'sample-a.pdf', pageCount: 1 }],
  pages: [
    { id: 'page-1', type: 'pdf', source: 'src-1', sourcePage: 1, rotation: 0 },
    { id: 'page-2', type: 'blank', template: 'grid', size: [595.28, 841.89], rotation: 90 },
  ],
  objects: [
    {
      id: 'ink-1',
      type: 'stroke',
      page: 'page-1',
      tool: 'pen',
      color: '#b3261e',
      width: 3,
      points: [
        [40, 60, 0.4],
        [180.5, 220.25, 0.9],
        [300, 90, 0.6],
      ],
    },
    {
      id: 'ink-2',
      type: 'stroke',
      page: 'page-2',
      tool: 'highlighter',
      color: '#ffcc0080',
      width: 14,
      points: [
        [10, 10, 1],
        [500, 10, 1],
      ],
    },
  ],
  tags: [{ id: 'tag-1', name: 'Exam', color: '#2c55c9' }],
  preferences: { zoom: 1.25 },
}

function writeNotebook(path: string): void {
  writeFileSync(
    path,
    zipSync({ 'board.json': strToU8(JSON.stringify(board)), [`sources/${hash}.pdf`]: pdf }),
  )
}

/** Makes the next native open/save dialogs answer with `path` instead of showing up. */
async function stubDialogs(kind: 'open' | 'save', path: string): Promise<void> {
  await launched.app.evaluate(
    ({ dialog }, { kind, path }) => {
      if (kind === 'open') {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
      } else {
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
      }
    },
    { kind, path },
  )
}

test('save as, close and reopen keeps pages and strokes identical', async () => {
  const { window } = launched
  const original = join(dir, 'Original.inkfold')
  const copy = join(dir, 'Copy.inkfold')
  writeNotebook(original)

  await stubDialogs('open', original)
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect(window.getByRole('heading', { name: 'Original' })).toBeVisible()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')

  await stubDialogs('save', copy)
  await window.keyboard.press('Control+Shift+S')
  await expect(window.getByRole('heading', { name: 'Copy' })).toBeVisible()
  await expect(window.getByTestId('save-status')).toHaveText('All changes saved')

  await window.getByRole('button', { name: 'Close notebook' }).click()
  const recents = window.getByRole('list', { name: 'Recent notebooks' })
  await expect(recents.getByRole('listitem')).toHaveCount(2)
  await expect(recents.getByRole('listitem').first()).toContainText('Copy')
  // the first page was rendered by pdf.js into a thumbnail
  await expect(recents.getByRole('listitem').first().locator('img')).toBeVisible()

  const files = unzipSync(new Uint8Array(readFileSync(copy)))
  expect(JSON.parse(strFromU8(files['board.json']!))).toEqual(board)
  expect(files[`sources/${hash}.pdf`]).toEqual(pdf)

  await recents.getByRole('button', { name: /^Copy/ }).click()
  await expect(window.getByRole('heading', { name: 'Copy' })).toBeVisible()
  await expect(window.getByTestId('page-count')).toHaveText('2 pages')
})

test('a new notebook is saved where the user picks, with the extension added', async () => {
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await expect(window.getByRole('heading', { name: 'Untitled notebook' })).toBeVisible()
  await expect(window.getByTestId('page-count')).toHaveText('No pages')

  await stubDialogs('save', join(dir, 'Lecture'))
  await window.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(window.getByRole('heading', { name: 'Lecture' })).toBeVisible()
  expect(existsSync(join(dir, 'Lecture.inkfold'))).toBe(true)

  // "Save as" sits in the menu attached to the save button
  await stubDialogs('save', join(dir, 'Copy'))
  await window.getByTestId('save-menu').click()
  await window.getByRole('menuitem', { name: 'Save as…' }).click()
  await expect(window.getByRole('heading', { name: 'Copy' })).toBeVisible()
})

test('a damaged file shows a friendly error and keeps the start screen', async () => {
  const { window } = launched
  const broken = join(dir, 'Broken.inkfold')
  writeFileSync(broken, 'this is not a zip archive')

  await stubDialogs('open', broken)
  await window.getByRole('button', { name: 'Open notebook' }).click()
  const alert = window.getByRole('alert')
  await expect(alert).toContainText('Could not open the notebook')
  await expect(alert).toContainText('damaged or is not an Inkfold notebook')
  await expect(window.getByRole('heading', { name: 'Recent notebooks' })).toBeVisible()
})

test('a moved notebook can be removed from the recent list', async () => {
  const { window } = launched
  const path = join(dir, 'Moving.inkfold')
  writeNotebook(path)
  await stubDialogs('open', path)
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await window.getByRole('button', { name: 'Close notebook' }).click()

  rmSync(path)
  await window
    .getByRole('list', { name: 'Recent notebooks' })
    .getByRole('button', { name: /^Moving/ })
    .click()
  await expect(window.getByRole('alert')).toContainText('moved or deleted')
  await window.getByRole('button', { name: 'Remove from list' }).click()
  await expect(window.getByRole('list', { name: 'Recent notebooks' })).toHaveCount(0)
  await expect(window.getByText('No recent notebooks.', { exact: false })).toBeVisible()
})
