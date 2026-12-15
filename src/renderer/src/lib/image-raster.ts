/** Turns a picture the PDF cannot hold itself (WebP, SVG, a turned JPEG) into PNG bytes. */

import type { ImageMime } from '@shared/notebook'

/** Longest side of the PNG, in pixels: sharp enough to print, small enough for a PDF. */
const MAX_SIDE = 3000

export async function rasterizePicture(
  bytes: Uint8Array,
  mime: ImageMime,
): Promise<Uint8Array | null> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // An SVG without a size reports 0: give it the size browsers use.
    const width = image.naturalWidth || 300
    const height = image.naturalHeight || 150
    // Vector pictures are drawn larger so they stay sharp; bitmaps are never enlarged.
    const target = mime === 'image/svg+xml' ? MAX_SIDE / 2 : Math.max(width, height)
    const scale = Math.min(MAX_SIDE, target) / Math.max(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
