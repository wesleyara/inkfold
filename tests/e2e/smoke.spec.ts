import { expect, test } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
})

test.afterEach(async () => {
  await launched.close()
})

test('the app opens and shows the start screen', async () => {
  const { window } = launched
  await expect(window).toHaveTitle('Inkfold')
  await expect(window.getByRole('heading', { name: 'Recent notebooks' })).toBeVisible()
  await expect(window.getByRole('button', { name: 'New notebook' })).toBeVisible()
  await expect(window.getByRole('button', { name: 'Open notebook' })).toBeVisible()
})
