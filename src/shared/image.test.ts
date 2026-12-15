import { describe, expect, it } from 'vitest'
import { detectImageMime, imageMatrix, placeImage, rotateImage, turnRotation } from './image'
import type { ImageObject } from './notebook'

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values)
const text = (value: string): Uint8Array => new TextEncoder().encode(value)

describe('detectImageMime', () => {
  it('recognizes the formats by their first bytes', () => {
    expect(detectImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    )
    expect(detectImageMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg')
    expect(detectImageMime(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe(
      'image/webp',
    )
    expect(detectImageMime(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml')
    expect(detectImageMime(text('<?xml version="1.0"?>\n<!-- x -->\n<svg width="1"/>'))).toBe(
      'image/svg+xml',
    )
  })

  it('rejects anything else', () => {
    expect(detectImageMime(text('hello'))).toBeNull()
    expect(detectImageMime(text('<html><svg/></html>'))).toBeNull()
    expect(detectImageMime(bytes())).toBeNull()
    // WAV also starts with RIFF
    expect(
      detectImageMime(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45)),
    ).toBeNull()
  })
})

describe('placeImage', () => {
  it('keeps a small picture at its own size, centered', () => {
    expect(placeImage([100, 50], [600, 800])).toEqual({ x: 250, y: 375, width: 100, height: 50 })
  })

  it('scales a big picture down to the page share without changing its proportions', () => {
    const box = placeImage([3000, 1500], [600, 800])
    expect(box.width).toBe(360)
    expect(box.height).toBe(180)
    expect(box.x).toBe(120)
  })
})

describe('rotation', () => {
  const image: ImageObject = {
    id: 'i',
    type: 'image',
    page: 'p',
    asset: 'a'.repeat(64),
    mime: 'image/png',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  }

  it('wraps around', () => {
    expect(turnRotation(undefined, 90)).toBe(90)
    expect(turnRotation(270, 90)).toBe(0)
    expect(turnRotation(0, -90)).toBe(270)
  })

  it('turns around the center and swaps the box', () => {
    const turned = rotateImage(image, 90)
    expect(turned).toMatchObject({ x: 150, y: 50, width: 100, height: 200, rotation: 90 })
    const back = rotateImage(turned, -90)
    expect(back).toEqual(image)
  })

  it('maps the corners of the picture onto the box', () => {
    const apply = (m: number[], u: number, v: number): [number, number] => [
      m[0]! * u + m[2]! * v + m[4]!,
      m[1]! * u + m[3]! * v + m[5]!,
    ]
    const natural: [number, number] = [20, 10]
    // upright: top left to top left
    expect(apply(imageMatrix(image, natural), 0, 0)).toEqual([100, 100])
    const cw = { ...image, width: 100, height: 200, rotation: 90 as const }
    // a quarter turn clockwise sends the top left corner to the top right of the box
    expect(apply(imageMatrix(cw, natural), 0, 0)).toEqual([200, 100])
    expect(apply(imageMatrix(cw, natural), 20, 10)).toEqual([100, 300])
    const flipped = { ...image, rotation: 180 as const }
    expect(apply(imageMatrix(flipped, natural), 0, 0)).toEqual([300, 200])
    const ccw = { ...image, width: 100, height: 200, rotation: 270 as const }
    expect(apply(imageMatrix(ccw, natural), 0, 0)).toEqual([100, 300])
  })
})
