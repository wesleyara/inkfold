/**
 * Pictures placed on a page (`ImageObject`): format detection and the geometry of placing and
 * turning them. Pure, like `crop.ts`; the box of an image (`x`, `y`, `width`, `height`) is what the
 * lasso moves and resizes, so its hit tests and transforms are the crop's.
 */

import type { ImageMime, ImageObject, PageRotation } from './notebook'

/** Share of the page a freshly placed picture may take in each direction. */
export const IMAGE_PAGE_SHARE = 0.6

/** Largest picture the app takes, in bytes (a bigger one would bloat the notebook and autosaves). */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean =>
  signature.every((byte, i) => bytes[offset + i] === byte)

/** The format of `bytes` from their first bytes (not from a file name), or `null`. */
export function detectImageMime(bytes: Uint8Array): ImageMime | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  // RIFF....WEBP
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp'
  }
  // SVG is text: look for an `<svg` tag near the start (after an XML prolog, comments, doctype).
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).replace(/^\uFEFF/, '')
  if (
    /^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(
      head,
    )
  ) {
    return 'image/svg+xml'
  }
  return null
}

const round = (value: number): number => Math.round(value * 100) / 100

/**
 * The box for a new picture of `natural` size on a page of `page` size (points): the picture's
 * own size when it fits in `IMAGE_PAGE_SHARE` of the page, else scaled down to it, centered. The
 * aspect ratio never changes.
 */
export function placeImage(
  natural: readonly [number, number],
  page: readonly [number, number],
): { x: number; y: number; width: number; height: number } {
  const [nw, nh] = natural
  const scale = Math.min(1, (page[0] * IMAGE_PAGE_SHARE) / nw, (page[1] * IMAGE_PAGE_SHARE) / nh)
  const width = round(Math.max(nw * scale, 1))
  const height = round(Math.max(nh * scale, 1))
  return {
    x: round((page[0] - width) / 2),
    y: round((page[1] - height) / 2),
    width,
    height,
  }
}

/** `rotation` turned by `delta` degrees (a multiple of 90), kept in 0..270. */
export function turnRotation(rotation: PageRotation | undefined, delta: number): PageRotation {
  return (((((rotation ?? 0) + delta) % 360) + 360) % 360) as PageRotation
}

/**
 * The image turned by a quarter turn around the middle of its box. The box keeps its center, and
 * swaps its width and height, so the picture keeps its proportions.
 */
export function rotateImage(image: ImageObject, delta: 90 | -90): ImageObject {
  const cx = image.x + image.width / 2
  const cy = image.y + image.height / 2
  const rotation = turnRotation(image.rotation, delta)
  const { rotation: _old, ...rest } = image
  void _old
  return {
    ...rest,
    x: round(cx - image.height / 2),
    y: round(cy - image.width / 2),
    width: image.height,
    height: image.width,
    ...(rotation === 0 ? {} : { rotation }),
  }
}

/** Whether the picture shows with its width and height swapped from the bytes' own. */
export const isSideways = (image: Pick<ImageObject, 'rotation'>): boolean =>
  image.rotation === 90 || image.rotation === 270

/**
 * The matrix of a canvas / PDF drawing of a picture of `natural` size into the box of `image`,
 * as `[a, b, c, d, e, f]` mapping picture pixels (origin top left, y down) to page points (y down).
 */
export function imageMatrix(
  image: Pick<ImageObject, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
  natural: readonly [number, number],
): [number, number, number, number, number, number] {
  const [nw, nh] = natural
  const { x, y, width: w, height: h } = image
  switch (image.rotation ?? 0) {
    case 90:
      // picture x runs down the box, picture y runs left
      return [0, h / nw, -(w / nh), 0, x + w, y]
    case 180:
      return [-(w / nw), 0, 0, -(h / nh), x + w, y + h]
    case 270:
      return [0, -(h / nw), w / nh, 0, x, y + h]
    default:
      return [w / nw, 0, 0, h / nh, x, y]
  }
}

/**
 * The EXIF orientation (1-8) of a JPEG, or 1 when it has none. Browsers turn the picture by it and
 * PDF viewers would not, so the export draws such a picture from a rasterized copy.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1
  let at = 2
  while (at + 4 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!
    if (marker === 0xe1 && startsWith(bytes, [0x45, 0x78, 0x69, 0x66, 0, 0], at + 4)) {
      const tiff = at + 10
      const little = bytes[tiff] === 0x49
      const u16 = (i: number): number =>
        little ? bytes[i]! | (bytes[i + 1]! << 8) : (bytes[i]! << 8) | bytes[i + 1]!
      const u32 = (i: number): number =>
        little ? u16(i) | (u16(i + 2) << 16) : ((u16(i) << 16) | u16(i + 2)) >>> 0
      const entries = u16(tiff + u32(tiff + 4))
      for (let i = 0; i < entries; i += 1) {
        const entry = tiff + u32(tiff + 4) + 2 + i * 12
        if (entry + 10 > bytes.length) return 1
        if (u16(entry) === 0x0112) return u16(entry + 8) || 1
      }
      return 1
    }
    if (marker === 0xda) return 1
    at += 2 + length
  }
  return 1
}
