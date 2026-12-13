import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp
let dir: string

const file = (name: string): string => join(dir, `${name}.inkfold`)
const cards = () => launched.window.getByRole('list', { name: 'Recent notebooks' })
const card = (name: string) =>
  cards()
    .getByRole('listitem')
    .filter({ has: launched.window.getByText(name, { exact: true }) })
const menuItem = (name: string) => launched.window.getByRole('menuitem', { name })

/** Saves a new notebook as `name` and goes back to the start screen. */
async function makeNotebook(name: string): Promise<void> {
  const { app, window } = launched
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
  }, file(name))
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(window.getByRole('heading', { name })).toBeVisible()
  await window.getByRole('button', { name: 'Close notebook' }).click()
}

async function rename(from: string, to: string): Promise<void> {
  await card(from).click({ button: 'right' })
  await menuItem('Rename…').click()
  const input = launched.window.getByRole('textbox', { name: 'Name' })
  await expect(input).toBeFocused()
  // The whole name is selected, so typing replaces it.
  await launched.window.keyboard.type(to)
  await launched.window.keyboard.press('Enter')
}

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-recents-'))
  // No file manager and no real trash: the calls are recorded instead.
  await launched.app.evaluate(async ({ shell }) => {
    const { rm } = process.getBuiltinModule('node:fs/promises')
    const calls: string[] = []
    Object.assign(globalThis, { shellCalls: calls })
    shell.showItemInFolder = (path) => void calls.push(`reveal ${path}`)
    shell.trashItem = async (path) => {
      calls.push(`trash ${path}`)
      await rm(path)
    }
  })
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const shellCalls = (): Promise<string[]> =>
  launched.app.evaluate(() => (globalThis as unknown as { shellCalls: string[] }).shellCalls)

test('right click, the more button and the keyboard open the same menu', async () => {
  const { window } = launched
  await makeNotebook('Physics')
  const menu = window.getByRole('menu')

  await card('Physics').click({ button: 'right' })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByRole('menuitem')).toHaveCount(7)
  await window.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await window.getByRole('button', { name: 'More actions for Physics' }).click()
  await expect(menu.getByRole('menuitem')).toHaveCount(7)
  await window.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await card('Physics')
    .getByRole('button', { name: /^Physics/ })
    .focus()
  await window.keyboard.press('Shift+F10')
  await expect(menu).toHaveCount(1)
  await menuItem('Show in folder').click()
  await expect.poll(shellCalls).toEqual([`reveal ${file('Physics')}`])

  await card('Physics').click({ button: 'right' })
  await menuItem('Copy path').click()
  await expect
    .poll(() => launched.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe(file('Physics'))
})

test('renames on disk and in the list, never over another notebook', async () => {
  const { window } = launched
  await makeNotebook('Math')
  await makeNotebook('Physics')

  await rename('Physics', 'Math')
  const dialog = window.getByRole('dialog')
  await expect(dialog).toContainText('A file with this name already exists')
  expect(existsSync(file('Physics'))).toBe(true)
  expect(existsSync(file('Math'))).toBe(true)
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await rename('Physics', 'Chemistry')
  await expect(dialog).toHaveCount(0)
  await expect(card('Chemistry')).toBeVisible()
  await expect(card('Physics')).toHaveCount(0)
  expect(existsSync(file('Chemistry'))).toBe(true)
  expect(existsSync(file('Physics'))).toBe(false)

  await card('Chemistry')
    .getByRole('button', { name: /^Chemistry/ })
    .click()
  await expect(window.getByRole('heading', { name: 'Chemistry' })).toBeVisible()
})

test('duplicates, removes from the list and moves to the trash', async () => {
  const { window } = launched
  await makeNotebook('Physics')

  await card('Physics').click({ button: 'right' })
  await menuItem('Duplicate').click()
  await expect(card('Physics (copy)')).toBeVisible()
  await expect(cards().getByRole('listitem')).toHaveCount(2)
  expect(existsSync(file('Physics (copy)'))).toBe(true)

  await card('Physics (copy)').click({ button: 'right' })
  await menuItem('Remove from list').click()
  await expect(cards().getByRole('listitem')).toHaveCount(1)
  expect(existsSync(file('Physics (copy)'))).toBe(true)

  await card('Physics').click({ button: 'right' })
  await menuItem('Move to trash…').click()
  const dialog = window.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(file('Physics'))).toBe(true)

  await card('Physics').click({ button: 'right' })
  await menuItem('Move to trash…').click()
  await dialog.getByRole('button', { name: 'Move to trash' }).click()
  await expect(window.getByText('No recent notebooks.', { exact: false })).toBeVisible()
  expect(await shellCalls()).toEqual([`trash ${file('Physics')}`])
})
