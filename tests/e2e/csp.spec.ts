import { expect, test } from '@playwright/test'
import { launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
})

test.afterEach(async () => {
  await launched.close()
})

test('the production build loads without Content Security Policy violations', async () => {
  const { window } = launched
  const violations: string[] = []
  window.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      violations.push(message.text())
    }
  })

  // Reload so the listener sees everything from the first request on.
  await window.reload()
  await window.waitForLoadState('load')
  await expect(window.getByRole('heading', { name: 'Recent notebooks' })).toBeVisible()
  // Make every bundled font face load, so inlined `data:` fonts are fetched too.
  await window.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)))
  })

  expect(violations).toEqual([])
})
