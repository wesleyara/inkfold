import { expect, test, type Page } from '@playwright/test'
import { fixture, launchApp, type LaunchedApp } from './app'

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
  await launched.window.getByRole('button', { name: 'New notebook' }).click()
})

test.afterEach(async () => {
  await launched.close()
})

/** Imports pages `range` of a fixture PDF through the import dialog. */
async function importPages(file: string, range: string, count: number): Promise<void> {
  const { app, window } = launched
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, fixture(file))
  await window.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = window.getByTestId('import-dialog')
  await dialog.getByLabel('Pages', { exact: true }).fill(range)
  await window.getByRole('button', { name: `Import ${count} pages` }).click()
  await expect(dialog).toHaveCount(0)
}

const viewer = (window: Page) => window.getByTestId('viewer')
const renderedPage = (window: Page, index: number) =>
  window.locator(`[data-page-index="${index}"] [data-rendered="true"]`)

/** Where the viewport point (x, y) falls on a page, as fractions of the page box. */
async function pageSpotAt(window: Page, x: number, y: number) {
  return window.evaluate(
    ([x, y]) => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="viewer-page"]')) {
        const r = el.getBoundingClientRect()
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return {
            index: Number(el.dataset['pageIndex']),
            u: (x - r.left) / r.width,
            v: (y - r.top) / r.height,
          }
        }
      }
      return null
    },
    [x, y] as const,
  )
}

async function zoomOf(window: Page): Promise<number> {
  return Number(await viewer(window).getAttribute('data-zoom'))
}

test('shows the pages with thumbnails; the current page follows clicks and the keyboard', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)

  const thumbs = window.getByTestId('thumbnail')
  await expect(thumbs).toHaveCount(3)
  await expect(thumbs.first()).toHaveAttribute('aria-current', 'page')
  await expect(window.getByTestId('page-position')).toHaveText('1 / 3')
  await expect(renderedPage(window, 0)).toHaveCount(1)

  // clicking a thumbnail scrolls the viewer to that page
  await window.getByRole('button', { name: 'Page 3', exact: true }).click()
  await expect(window.getByTestId('page-position')).toHaveText('3 / 3')
  await expect(window.getByRole('button', { name: 'Page 3', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(renderedPage(window, 2)).toHaveCount(1)

  // Up/Down move between thumbnails
  await window.keyboard.press('ArrowUp')
  await expect(window.getByTestId('page-position')).toHaveText('2 / 3')

  // the toolbar buttons too
  await window.getByRole('button', { name: 'Previous page' }).click()
  await expect(window.getByTestId('page-position')).toHaveText('1 / 3')

  // the thumbnail panel collapses and comes back
  await window.getByTestId('toggle-thumbnails').click()
  await expect(window.getByTestId('thumbnails')).toHaveCount(0)
  await window.getByTestId('toggle-thumbnails').click()
  await expect(thumbs).toHaveCount(3)
})

test('the "+" between thumbnails inserts a blank page there', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  await window.getByRole('button', { name: 'Insert a blank page after page 1' }).click()
  await window.getByRole('menuitem', { name: 'Add page (Plain)' }).click()
  await expect(window.getByTestId('page-count')).toHaveText('4 pages')
  await expect(window.getByTestId('page-position')).toHaveText('2 / 4')
  await expect(renderedPage(window, 1)).toHaveCount(1)
})

test('a 200 page notebook stays virtualized and scrolls to the end without stalling', async () => {
  test.setTimeout(90_000)
  const { window } = launched
  await importPages('long.pdf', '1-200', 200)
  await expect(window.getByTestId('page-count')).toHaveText('200 pages')
  await expect(renderedPage(window, 0)).toHaveCount(1)

  // only the pages near the viewport are in the DOM
  expect(await window.getByTestId('viewer-page').count()).toBeLessThanOrEqual(15)
  expect(await window.getByTestId('thumbnail').count()).toBeLessThanOrEqual(30)

  // scroll through the whole notebook, one step per frame, and time the frames
  const stats = await viewer(window).evaluate(async (el) => {
    const frames: number[] = []
    let last = performance.now()
    const step = el.clientHeight / 2
    while (el.scrollTop + el.clientHeight < el.scrollHeight - 1) {
      el.scrollTop += step
      await new Promise(requestAnimationFrame)
      const now = performance.now()
      frames.push(now - last)
      last = now
    }
    frames.sort((a, b) => a - b)
    return {
      steps: frames.length,
      median: frames[Math.floor(frames.length / 2)]!,
      worst: frames[frames.length - 1]!,
      mounted: document.querySelectorAll('[data-testid="viewer-page"]').length,
    }
  })
  expect(stats.steps).toBeGreaterThan(100)
  // A stall would be a frame of hundreds of ms; normal frames are ~16 ms.
  expect(stats.median).toBeLessThan(50)
  expect(stats.worst).toBeLessThan(500)
  expect(stats.mounted).toBeLessThanOrEqual(15)

  await expect(window.getByTestId('page-position')).toHaveText('200 / 200')
  await expect(renderedPage(window, 199)).toHaveCount(1)
  await expect(window.getByRole('button', { name: 'Page 200', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )

  // Home goes back to the first page
  await viewer(window).focus()
  await window.keyboard.press('Home')
  await expect(window.getByTestId('page-position')).toHaveText('1 / 200')
  await expect(renderedPage(window, 0)).toHaveCount(1)
})

test('zooming with Ctrl+wheel keeps the point under the cursor', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  await expect(renderedPage(window, 0)).toHaveCount(1)

  const box = (await viewer(window).boundingBox())!
  const x = box.x + box.width * 0.62
  const y = box.y + box.height * 0.4
  await window.mouse.move(x, y)
  const before = (await pageSpotAt(window, x, y))!
  expect(before).not.toBeNull()
  const zoomBefore = await zoomOf(window)

  await window.keyboard.down('Control')
  for (let i = 0; i < 3; i += 1) await window.mouse.wheel(0, -120)
  await window.keyboard.up('Control')
  await expect.poll(() => zoomOf(window)).toBeGreaterThan(zoomBefore * 1.5)
  // let the scroll position settle after the last wheel step
  await window.waitForTimeout(200)

  const after = (await pageSpotAt(window, x, y))!
  expect(after.index).toBe(before.index)
  expect(after.u).toBeCloseTo(before.u, 2)
  expect(after.v).toBeCloseTo(before.v, 2)

  // the whole window did not zoom, only the pages
  expect(await window.evaluate(() => globalThis.devicePixelRatio)).toBe(
    await launched.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor(),
    ),
  )
})

test('zoom presets, fit modes and shortcuts', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  const dpr = await window.evaluate(() => globalThis.devicePixelRatio)

  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: '200%' }).click()
  await expect(viewer(window)).toHaveAttribute('data-zoom', '2.0000')
  await expect(window.getByTestId('zoom-menu')).toHaveText('200%')
  await expect(renderedPage(window, 0)).toHaveCount(1)

  await window.keyboard.press('Control+-')
  await expect(viewer(window)).toHaveAttribute('data-zoom', '1.7500')
  await window.keyboard.press('Control+=')
  await expect(viewer(window)).toHaveAttribute('data-zoom', '2.0000')
  // the app zooms its pages, not the window
  expect(await window.evaluate(() => globalThis.devicePixelRatio)).toBe(dpr)

  // fit page shows a whole page; fit width (Ctrl+0) fills the width
  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: 'Fit page' }).click()
  const page = window.locator('[data-page-index="0"]')
  const vbox = (await viewer(window).boundingBox())!
  await expect.poll(async () => (await page.boundingBox())!.height).toBeLessThan(vbox.height)
  await window.keyboard.press('Control+0')
  await expect
    .poll(async () => (await page.boundingBox())!.width)
    // the viewer width minus the padding and the scrollbar
    .toBeGreaterThan(vbox.width - 80)
})

test('single page mode shows one page at a time; Space+drag pans', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)

  await window.getByRole('button', { name: 'Single page' }).click()
  await expect(window.getByTestId('viewer-page')).toHaveCount(1)
  await viewer(window).focus()
  await window.keyboard.press('PageDown')
  await expect(window.getByTestId('page-position')).toHaveText('2 / 3')
  await expect(window.locator('[data-page-index="1"]')).toHaveCount(1)
  await window.keyboard.press('End')
  await expect(window.getByTestId('page-position')).toHaveText('3 / 3')

  // zoom in so the page is bigger than the window, then pan with Space+drag
  await window.getByTestId('zoom-menu').click()
  await window.getByRole('menuitem', { name: '300%' }).click()
  await viewer(window).focus()
  const box = (await viewer(window).boundingBox())!
  const start = await viewer(window).evaluate((el) => [el.scrollLeft, el.scrollTop])
  await window.keyboard.down('Space')
  await window.mouse.move(box.x + 300, box.y + 300)
  await window.mouse.down()
  await window.mouse.move(box.x + 200, box.y + 150, { steps: 5 })
  await window.mouse.up()
  await window.keyboard.up('Space')
  const end = await viewer(window).evaluate((el) => [el.scrollLeft, el.scrollTop])
  expect(end[0]! - start[0]!).toBeCloseTo(100, -1)
  expect(end[1]! - start[1]!).toBeCloseTo(150, -1)

  // back to continuous: all pages scroll again
  await window.getByRole('button', { name: 'Continuous scroll' }).click()
  await expect.poll(() => window.getByTestId('viewer-page').count()).toBeGreaterThan(1)
  await expect(window.getByTestId('page-position')).toHaveText('3 / 3')
})

test('trackpad and two-finger pinches zoom as much as the fingers move', async () => {
  const { window } = launched
  await importPages('sample-a.pdf', '1-3', 3)
  await expect(renderedPage(window, 0)).toHaveCount(1)
  const cdp = await window.context().newCDPSession(window)
  const box = (await viewer(window).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const resetTo100 = async () => {
    await window.getByTestId('zoom-menu').click()
    await window.getByRole('menuitem', { name: '100%' }).click()
    await expect(viewer(window)).toHaveAttribute('data-zoom', '1.0000')
  }

  // a trackpad pinch reaches the page as Ctrl+wheel events with fractional deltas
  await resetTo100()
  await cdp.send('Input.synthesizePinchGesture', {
    x,
    y,
    scaleFactor: 1.5,
    relativeSpeed: 400,
    gestureSourceType: 'mouse',
  })
  await expect.poll(() => zoomOf(window)).toBeCloseTo(1.5, 1)

  // two fingers moving from 120 px to 180 px apart
  await resetTo100()
  const fingers = (half: number) => [
    { x: x - half, y, id: 1 },
    { x: x + half, y, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(60) })
  for (let half = 65; half <= 90; half += 5) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(half) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => zoomOf(window)).toBeCloseTo(1.5, 2)

  // only the pages zoomed, never the window
  expect(await window.evaluate(() => globalThis.visualViewport?.scale)).toBe(1)
})
