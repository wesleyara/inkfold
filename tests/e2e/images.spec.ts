import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { launchApp, type LaunchedApp } from './app'

interface Saved {
  pages: { id: string }[]
  objects: { type: string; page: string; asset: string; mime: string; rotation?: number }[]
}

let launched: LaunchedApp
let dir: string
let file: string
let png: Buffer
let pngPath: string

/** A solid red PNG of the given size. */
function makePng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0)])
  for (let x = 0; x < width; x += 1) row[1 + x * 3] = 255
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test.beforeEach(async () => {
  launched = await launchApp()
  dir = mkdtempSync(join(tmpdir(), 'inkfold-e2e-images-'))
  file = join(dir, 'Images.inkfold')
  png = makePng(200, 100)
  pngPath = join(dir, 'red.png')
  writeFileSync(pngPath, png)
  const { window, app } = launched
  await window.getByRole('button', { name: 'New notebook' }).click()
  await window.keyboard.press('Control+Shift+N')
  await expect(window.getByTestId('page-count')).toHaveText('1 page')
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [paths[0]] })) as never
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: paths[1] })) as never
    },
    [pngPath, file],
  )
})

test.afterEach(async () => {
  await launched.close()
  rmSync(dir, { recursive: true, force: true })
})

const save = async (): Promise<{ board: Saved; entries: string[] }> => {
  await launched.window.keyboard.press('Control+S')
  await expect(launched.window.getByTestId('save-status')).toHaveText('All changes saved')
  const files = unzipSync(new Uint8Array(readFileSync(file)))
  return {
    board: JSON.parse(strFromU8(files['board.json']!)) as Saved,
    entries: Object.keys(files).filter((name) => name.startsWith('assets/')),
  }
}

/** Whether the layer under the ink of the first page has anything drawn. */
const pictureDrawn = () =>
  launched.window
    .locator('[data-page-index="0"] canvas[data-layer="crops"]')
    .evaluate((canvas: HTMLCanvasElement) => {
      if (canvas.width === 0) return false
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      return data.some((value, i) => i % 4 === 3 && value > 0)
    })

test('inserts by file, clipboard and drop; stores each picture once; rotates; exports it', async () => {
  const { window, app } = launched
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)

  // By file.
  await window.getByTestId('insert-image').click()
  await expect.poll(pictureDrawn).toBe(true)
  await expect(window.getByRole('button', { name: 'Rotate image right' })).toBeVisible()

  // From the system clipboard.
  await app.evaluate(
    async ({ clipboard, ClipboardItem }, bytes) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
      await clipboard.write([new ClipboardItem({ 'image/png': blob })])
    },
    [...png],
  )
  await window.keyboard.press('Control+V')
  await expect.poll(async () => (await save()).board.objects.length).toBe(2)

  // Dropped on the notebook.
  await window.evaluate(
    async (bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' }))
      document
        .querySelector('.notebook')!
        .dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
        )
    },
    [...png],
  )
  await expect.poll(async () => (await save()).board.objects.length).toBe(3)

  // Three images, one stored picture; the page of the notebook is the page they sit on.
  const { board, entries } = await save()
  expect(board.objects.every((o) => o.type === 'image' && o.mime === 'image/png')).toBe(true)
  // The file and the drop are the same bytes: one entry. The system clipboard hands the picture
  // back re-encoded, so that copy may be another one; each distinct picture is stored once.
  expect(board.objects[0]!.asset).toBe(board.objects[2]!.asset)
  const distinct = [...new Set(board.objects.map((o) => `assets/${o.asset}`))]
  expect(entries.sort()).toEqual(distinct.sort())
  expect(board.objects.every((o) => o.page === board.pages[0]!.id)).toBe(true)

  // Rotating the selected picture is one undo step.
  await window.getByRole('button', { name: 'Rotate image right' }).click()
  await expect.poll(async () => (await save()).board.objects.at(-1)?.rotation).toBe(90)
  await window.keyboard.press('Control+Z')
  await expect.poll(async () => (await save()).board.objects.at(-1)?.rotation).toBeUndefined()

  // It is in the exported PDF, even without annotations.
  const pdf = join(dir, 'out.pdf')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as never
  }, pdf)
  await window.getByRole('button', { name: 'Export PDF' }).click()
  await window.getByRole('button', { name: 'Export 1 page', exact: true }).click()
  await expect(window.getByTestId('export-dialog')).toContainText(`Exported to ${pdf}`)
  const doc = await PDFDocument.load(readFileSync(pdf))
  const content = doc.context
    .enumerateIndirectObjects()
    .filter(
      ([, o]) => 'dict' in o && String((o as never as { dict: unknown }).dict).includes('Image'),
    )
  expect(content.length).toBeGreaterThan(0)
})

test('reopens a saved notebook with its pictures', async () => {
  const { window } = launched
  await window.getByTestId('insert-image').click()
  await expect.poll(pictureDrawn).toBe(true)
  await save()
  await window.getByRole('button', { name: 'Close notebook' }).click()
  await launched.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, file)
  await window.getByRole('button', { name: 'Open notebook' }).click()
  await expect.poll(pictureDrawn).toBe(true)
})

test('says when a file is not a usable picture', async () => {
  const { window, app } = launched
  const bad = join(dir, 'notes.png')
  writeFileSync(bad, 'not a picture')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, bad)
  await window.getByTestId('insert-image').click()
  await expect(window.getByTestId('image-notice')).toContainText('Not added: 1')
  expect((await save()).board.objects).toHaveLength(0)
})

test('pastes picture files copied in a file manager, which reach the clipboard as paths', async () => {
  const { window, app } = launched
  const other = join(dir, 'My Pictures (2).png')
  writeFileSync(other, makePng(40, 40))
  await app.evaluate(
    async ({ clipboard, ClipboardItem }, uris) => {
      const blob = new Blob([uris.join('\r\n')], { type: 'text/uri-list' })
      await clipboard.write([new ClipboardItem({ 'text/uri-list': blob })])
    },
    [
      pathToFileURL(pngPath).href,
      pathToFileURL(other).href,
      pathToFileURL(join(dir, 'x.pdf')).href,
    ],
  )
  await window.keyboard.press('Control+V')
  await expect.poll(async () => (await save()).board.objects.length).toBe(2)
  await expect.poll(pictureDrawn).toBe(true)
})

test('the move tool picks a picture up and moves it, even after it was pasted', async () => {
  const { window, app } = launched
  await expect(window.locator('[data-page-index="0"] [data-rendered="true"]')).toHaveCount(1)
  await app.evaluate(
    async ({ clipboard, ClipboardItem }, bytes) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
      await clipboard.write([new ClipboardItem({ 'image/png': blob })])
    },
    [...png],
  )
  await window.keyboard.press('Control+V')
  await expect.poll(async () => (await save()).board.objects.length).toBe(1)
  const before = (await save()).board.objects[0] as unknown as {
    x: number
    y: number
    width: number
    height: number
  }

  // Nothing selected, as after a click on empty paper: the tool itself has to find the picture.
  await window.keyboard.press('Escape')
  await window.keyboard.press('v')
  // Zoom out until the whole page is on screen, then press on the picture's middle.
  for (let i = 0; i < 4; i += 1) await window.keyboard.press('Control+-')
  const page = (await window.locator('[data-page-index="0"]').boundingBox())!
  const scale = page.width / 595
  const at = {
    x: page.x + (before.x + before.width / 2) * scale,
    y: page.y + (before.y + before.height / 2) * scale,
  }
  await window.mouse.move(at.x, at.y)
  await window.mouse.down()
  await window.mouse.move(at.x + 60, at.y + 40, { steps: 8 })
  await window.mouse.up()
  await expect
    .poll(async () => ((await save()).board.objects[0] as unknown as { x: number }).x)
    .toBeGreaterThan(before.x)
})
