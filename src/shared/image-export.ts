/**
 * Draws the pictures of a page into the exported PDF. PNG and JPEG bytes are embedded as they are;
 * WebP, SVG (and JPEGs a viewer would turn differently) come as PNG from `rasterize`, which lives in
 * the renderer. Pure otherwise, like `markdown-export.ts`.
 */

import {
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFDocument,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib'
import { imageMatrix, jpegOrientation } from './image'
import type { ImageMime, ImageObject } from './notebook'

/** Makes a PNG of a picture the PDF cannot hold itself; `null` when it cannot be drawn. */
export type ImageRasterizer = (bytes: Uint8Array, mime: ImageMime) => Promise<Uint8Array | null>

type Matrix = [number, number, number, number, number, number]

/** Why a picture could not be put in the PDF; the export reports it like a missing source. */
export class MissingImageError extends Error {
  constructor(readonly asset: string) {
    super(`Missing or unreadable picture ${asset}`)
    this.name = 'MissingImageError'
  }
}

/**
 * `imageMatrix` (picture pixels, y down, to ink) composed with the unit square of a PDF image
 * (origin bottom left, y up), as the `cm` operands that draw it.
 */
export function pdfImageMatrix(image: ImageObject, natural: readonly [number, number]): Matrix {
  const [a, b, c, d, e, f] = imageMatrix(image, natural)
  const [nw, nh] = natural
  return [a * nw, b * nw, -c * nh, -d * nh, e + c * nh, f + d * nh]
}

/** Draws the pictures of one page; `matrix` takes ink coordinates to the PDF page. */
export function imageDrawer(
  target: PDFDocument,
  assets: Readonly<Record<string, Uint8Array>>,
  rasterize?: ImageRasterizer,
) {
  const embedded = new Map<string, Promise<PDFImage>>()

  const embedPng = async (bytes: Uint8Array, mime: ImageMime, hash: string): Promise<PDFImage> => {
    const png = rasterize ? await rasterize(bytes, mime) : null
    if (!png) throw new MissingImageError(hash)
    return target.embedPng(png)
  }

  const embed = (image: ImageObject): Promise<PDFImage> => {
    let known = embedded.get(image.asset)
    if (!known) {
      const bytes = assets[image.asset]
      if (!bytes) throw new MissingImageError(image.asset)
      known = (async () => {
        try {
          if (image.mime === 'image/png') return await target.embedPng(bytes)
          if (image.mime === 'image/jpeg' && jpegOrientation(bytes) === 1) {
            return await target.embedJpg(bytes)
          }
        } catch {
          // A file the PDF library cannot read may still be drawable by the browser.
        }
        return embedPng(bytes, image.mime, image.asset)
      })()
      embedded.set(image.asset, known)
    }
    return known
  }

  return async (page: PDFPage, images: readonly ImageObject[], matrix: Matrix): Promise<void> => {
    const operators: PDFOperator[] = []
    for (const image of images) {
      const picture = await embed(image)
      const name = page.node.newXObject('Image', picture.ref)
      operators.push(
        pushGraphicsState(),
        concatTransformationMatrix(...matrix),
        concatTransformationMatrix(...pdfImageMatrix(image, [picture.width, picture.height])),
        drawObject(name),
        popGraphicsState(),
      )
    }
    page.pushOperators(...operators)
  }
}
