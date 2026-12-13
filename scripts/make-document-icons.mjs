// Renders resources/document.svg (the icon of `.inkfold` files) to the PNG and ICO files the
// installers use. Run with Electron, which is the rasterizer:
//   pnpm exec electron scripts/make-document-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app, BrowserWindow } from 'electron'

const resources = resolve(import.meta.dirname, '../resources')
const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512]
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

/** An ICO file whose images are PNGs (supported since Windows Vista). */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16
    // 0 means 256.
    header.writeUInt8(size % 256, at)
    header.writeUInt8(size % 256, at + 1)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(png.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...images.map((image) => image.png)])
}

void app.whenReady().then(async () => {
  const svg = readFileSync(join(resources, 'document.svg')).toString('base64')
  const win = new BrowserWindow({ show: false })
  await win.loadURL('about:blank')
  const render = async (size) => {
    const url = await win.webContents.executeJavaScript(`new Promise((done, fail) => {
      const image = new Image()
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = ${size}
        canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
        done(canvas.toDataURL('image/png'))
      }
      image.onerror = fail
      image.src = 'data:image/svg+xml;base64,${svg}'
    })`)
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  }
  mkdirSync(join(resources, 'linux/icons'), { recursive: true })
  for (const size of PNG_SIZES) {
    writeFileSync(join(resources, `linux/icons/${size}x${size}.png`), await render(size))
  }
  const images = []
  for (const size of ICO_SIZES) images.push({ size, png: await render(size) })
  writeFileSync(join(resources, 'document.ico'), ico(images))
  app.quit()
})
