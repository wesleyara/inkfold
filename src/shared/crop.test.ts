import { describe, expect, it } from 'vitest'
import {
  compose,
  cropBounds,
  cropOf,
  cropSamples,
  hitsCrop,
  invert,
  mapCropCenter,
  MIN_CROP_SIZE,
  regionFromCorners,
  transformCrop,
  type Affine,
} from './crop'
import { objectAt, objectsBounds, objectsInPolygon, placeObjects, rectPolygon } from './lasso'

const crop = cropOf('s', 3, [10, 20, 100, 50], 'p', 'c')

describe('regionFromCorners', () => {
  it('takes any two opposite corners, in any order', () => {
    expect(regionFromCorners([110, 70], [10, 20], [600, 800])).toEqual([10, 20, 100, 50])
  })

  it('keeps the region on the page', () => {
    expect(regionFromCorners([-50, -50], [700, 900], [600, 800])).toEqual([0, 0, 600, 800])
  })

  it('refuses a stray click or a sliver', () => {
    expect(regionFromCorners([5, 5], [5 + MIN_CROP_SIZE - 1, 100], [600, 800])).toBeNull()
  })
})

describe('cropOf', () => {
  it('starts where the region was cut, at the same size', () => {
    expect(cropBounds(crop)).toEqual({ x: 10, y: 20, width: 100, height: 50 })
    expect(crop).toMatchObject({
      type: 'crop',
      source: 's',
      sourcePage: 3,
      rect: [10, 20, 100, 50],
    })
  })
})

describe('moving and resizing', () => {
  it('maps the placement and keeps the region', () => {
    const next = transformCrop(
      crop,
      { x: 10, y: 20, width: 100, height: 50 },
      { x: 0, y: 0, width: 200, height: 100 },
    )
    expect(next).toMatchObject({ x: 0, y: 0, width: 200, height: 100, rect: [10, 20, 100, 50] })
    expect(next.id).toBe('c')
  })

  it('carries only the middle through a turn, so it stays upright', () => {
    const next = mapCropCenter(crop, ([x, y]) => [x + 30, y + 40])
    expect(next).toMatchObject({ x: 40, y: 60, width: 100, height: 50 })
  })
})

describe('hit tests', () => {
  it('is hit inside its box, and by a pointer close to it', () => {
    expect(hitsCrop(crop, [50, 40], [50, 40], 0)).toBe(true)
    expect(hitsCrop(crop, [5, 40], [5, 40], 8)).toBe(true)
    expect(hitsCrop(crop, [200, 200], [200, 200], 8)).toBe(false)
  })

  it('has nine sample points for the lasso', () => {
    expect(cropSamples(crop)).toHaveLength(9)
  })
})

describe('with the lasso', () => {
  it('is caught when the lasso covers most of it, and by a tap', () => {
    expect(objectsInPolygon([crop], rectPolygon([0, 0], [120, 80]))).toEqual([crop])
    expect(objectsInPolygon([crop], rectPolygon([300, 300], [400, 400]))).toEqual([])
    expect(objectAt([crop], [50, 40], 4)).toBe(crop)
  })

  it('counts in the selection box', () => {
    expect(objectsBounds([crop])).toEqual({ x: 10, y: 20, width: 100, height: 50 })
  })

  it('is placed on a turned page by its middle, and kept on the page', () => {
    const [placed] = placeObjects(
      [crop],
      { size: [600, 800], rotation: 0 },
      { size: [800, 600], rotation: 90 },
    )
    expect(placed).toMatchObject({ width: 100, height: 50 })
    expect(placed!.x).toBeGreaterThanOrEqual(0)
    expect(placed!.x + placed!.width).toBeLessThanOrEqual(800)
    expect(placed!.y + placed!.height).toBeLessThanOrEqual(600)
  })

  it('shrinks to fit a page smaller than itself', () => {
    const big = cropOf('s', 1, [0, 0, 600, 800], 'p', 'big')
    const [placed] = placeObjects(
      [big],
      { size: [600, 800], rotation: 0 },
      { size: [300, 400], rotation: 0 },
    )
    expect(placed!.width).toBeCloseTo(300)
    expect(placed!.height).toBeCloseTo(400)
  })
})

describe('affine helpers', () => {
  it('inverts and composes', () => {
    const m: Affine = [2, 0, 0, -3, 10, 20]
    const [a, b, c, d, e, f] = compose(m, invert(m))
    expect([a, b, c, d, e, f].map((n) => Math.round(n * 1e9) / 1e9)).toEqual([1, 0, 0, 1, 0, 0])
  })
})
