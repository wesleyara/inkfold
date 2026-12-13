import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { launchApp, launchSecondInstance, type LaunchedApp } from './app'

let launched: LaunchedApp | undefined
let dir: string
let userData: string

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-open-'))
  userData = join(dir, 'user-data')
})

test.afterEach(async () => {
  await launched?.close()
  launched = undefined
  rmSync(dir, { recursive: true, force: true })
})

/** A notebook as older builds wrote it, without the `mimetype` entry. */
function writeNotebook(name: string): string {
  const path = join(dir, `${name}.inkfold`)
  const board = {
    schemaVersion: 1,
    sources: [],
    pages: [],
    objects: [],
    tags: [],
    preferences: {},
  }
  writeFileSync(path, zipSync({ 'board.json': strToU8(JSON.stringify(board)) }))
  return path
}

const heading = (name: string) => launched!.window.getByRole('heading', { name })

test('starting the app with a notebook path opens it', async () => {
  launched = await launchApp(userData, [writeNotebook('Notes')])
  await expect(heading('Notes')).toBeVisible()
})

test('a second start opens the notebook in the running app', async () => {
  launched = await launchApp(userData, [writeNotebook('Notes')])
  await expect(heading('Notes')).toBeVisible()

  // Without the extension: the system also recognizes a notebook by its content.
  const bare = join(dir, 'Other')
  copyFileSync(writeNotebook('Source'), bare)
  await launchSecondInstance(userData, [bare])

  await expect(heading('Other')).toBeVisible()
  expect(launched.app.windows()).toHaveLength(1)
})

test('a second start keeps a never-saved notebook until the user decides', async () => {
  launched = await launchApp(userData)
  const { window } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')

  await launchSecondInstance(userData, [writeNotebook('Notes')])

  const prompt = window.getByRole('dialog', { name: 'Save changes before closing?' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(heading('Untitled notebook')).toBeVisible()
})

test('a broken file is reported over the open notebook', async () => {
  launched = await launchApp(userData, [writeNotebook('Notes')])
  await expect(heading('Notes')).toBeVisible()
  const broken = join(dir, 'broken.inkfold')
  writeFileSync(broken, 'not a zip')

  await launchSecondInstance(userData, [broken])

  await expect(launched.window.getByRole('alert')).toBeVisible()
  await expect(heading('Notes')).toBeVisible()
})
