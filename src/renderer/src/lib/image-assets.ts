/**
 * Pictures of the open notebooks, as the viewer needs them: the bytes by hash (registered when a
 * notebook opens or a picture is added), and the decoded `HTMLImageElement`s, loaded once. The
 * archive keeps one entry per hash, so every image object with the same picture shares one decode.
 */

import { detectImageMime } from '@shared/image'
import type { ImageMime } from '@shared/notebook'

/** What an SVG without a size reports, as browsers do. */
const FALLBACK_SIZE: [number, number] = [300, 150]

const bytesByHash = new Map<string, Uint8Array>()
const decoded = new Map<string, HTMLImageElement>()
const pending = new Map<string, Promise<HTMLImageElement | null>>()
const listeners = new Set<() => void>()

/** Remembers the bytes of a picture; the same hash again is a no-op. */
export function registerAsset(hash: string, bytes: Uint8Array): void {
  if (!bytesByHash.has(hash)) bytesByHash.set(hash, bytes)
}

export const assetBytes = (hash: string): Uint8Array | undefined => bytesByHash.get(hash)

/** Calls `listener` whenever a picture finishes loading; returns the way to stop. */
export function onImageLoaded(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The picture if it is already decoded. */
export const cachedImage = (hash: string): HTMLImageElement | undefined => decoded.get(hash)

/** Size of the picture in its own pixels (SVG: its declared size, else a default). */
export function naturalSize(image: HTMLImageElement): [number, number] {
  return image.naturalWidth > 0 && image.naturalHeight > 0
    ? [image.naturalWidth, image.naturalHeight]
    : FALLBACK_SIZE
}

function decode(bytes: Uint8Array, mime: ImageMime): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })
}

/**
 * Decodes the picture with this hash (it must have been registered) and tells the listeners.
 * `null` when the bytes are not a picture the browser can draw.
 */
export function loadImage(hash: string): Promise<HTMLImageElement | null> {
  const ready = decoded.get(hash)
  if (ready) return Promise.resolve(ready)
  const running = pending.get(hash)
  if (running) return running
  const bytes = bytesByHash.get(hash)
  const mime = bytes ? detectImageMime(bytes) : null
  if (!bytes || !mime) return Promise.resolve(null)
  const task = decode(bytes, mime).then((image) => {
    pending.delete(hash)
    if (image) {
      decoded.set(hash, image)
      for (const listener of listeners) listener()
    }
    return image
  })
  pending.set(hash, task)
  return task
}

/** Bytes, format and size of a picture a user brought in, or `null` if it is not a usable picture. */
export async function inspectPicture(
  bytes: Uint8Array,
): Promise<{ mime: ImageMime; width: number; height: number } | null> {
  const mime = detectImageMime(bytes)
  if (!mime) return null
  const image = await decode(bytes, mime)
  if (!image) return null
  const [width, height] = naturalSize(image)
  return { mime, width, height }
}
