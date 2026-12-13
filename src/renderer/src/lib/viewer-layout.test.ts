import { describe, expect, it } from 'vitest'
import type { PageSize } from '@shared/page-template'
import {
  anchorAt,
  anchorPoint,
  bitmapWidth,
  clampZoom,
  computeLayout,
  currentPageAt,
  fitPageZoom,
  fitWidthZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  PX_PER_POINT,
  scrollForAnchor,
  stepZoom,
  visibleRange,
  wheelZoomFactor,
} from './viewer-layout'

const options = { gap: 10, padding: 20 }
/** 75 x 150 pt pages are 100 x 200 CSS px at 100%. */
const page: PageSize = [75, 150]
const pages = (n: number): PageSize[] => Array.from({ length: n }, () => page)

describe('computeLayout', () => {
  it('stacks pages with gaps and padding, centered in the viewport', () => {
    const layout = computeLayout(pages(3), 1, 300, options)
    expect(layout.rects.map((r) => r.top)).toEqual([20, 230, 440])
    expect(layout.rects[0]).toMatchObject({ left: 100, width: 100, height: 200 })
    expect(layout.height).toBe(20 + 3 * 200 + 2 * 10 + 20)
    expect(layout.width).toBe(300)
  })

  it('grows wider than the viewport when the pages are, and centers narrower pages', () => {
    const layout = computeLayout([page, [150, 150]], 1, 100, options)
    expect(layout.width).toBe(200 + 40)
    expect(layout.rects[0]!.left).toBe(70)
    expect(layout.rects[1]!.left).toBe(20)
  })

  it('scales with zoom', () => {
    const layout = computeLayout(pages(1), 2, 100, options)
    expect(layout.rects[0]).toMatchObject({ width: 200, height: 400 })
  })

  it('draws every page at a fixed width for thumbnails', () => {
    const layout = computeLayout([page, [150, 75]], 1, 140, options, 100)
    expect(layout.rects.map((r) => [r.width, r.height])).toEqual([
      [100, 200],
      [100, 50],
    ])
  })

  it('is empty without pages', () => {
    expect(computeLayout([], 1, 300, options)).toEqual({ rects: [], width: 300, height: 0 })
  })
})

describe('visibleRange', () => {
  const layout = computeLayout(pages(200), 1, 300, options)

  it('returns only the pages crossing the viewport', () => {
    // page i spans [20 + 210 i, 220 + 210 i)
    expect(visibleRange(layout, 0, 500)).toEqual([0, 3])
    expect(visibleRange(layout, 21000, 300)).toEqual([99, 102])
  })

  it('adds the overscan above and below', () => {
    expect(visibleRange(layout, 2100, 210, 210)).toEqual([8, 12])
  })

  it('stays in bounds at the ends and without pages', () => {
    expect(visibleRange(layout, layout.height, 500)).toEqual([199, 200])
    expect(visibleRange(computeLayout([], 1, 300, options), 0, 500)).toEqual([0, 0])
  })

  it('keeps a 200 page notebook cheap: a handful of pages mounted anywhere', () => {
    for (let top = 0; top < layout.height; top += 997) {
      const [start, end] = visibleRange(layout, top, 800, 800)
      expect(end - start).toBeLessThanOrEqual(13)
    }
  })
})

describe('currentPageAt', () => {
  const layout = computeLayout(pages(5), 1, 300, options)

  it('picks the page taking most of the viewport', () => {
    expect(currentPageAt(layout, 0, 300)).toBe(0)
    expect(currentPageAt(layout, 200, 300)).toBe(1)
    expect(currentPageAt(layout, 640, 200)).toBe(3)
  })

  it('returns -1 without pages', () => {
    expect(currentPageAt(computeLayout([], 1, 300, options), 0, 300)).toBe(-1)
  })
})

describe('zoom levels', () => {
  it('fits the width and the whole page', () => {
    expect(fitWidthZoom(page, 140, options)).toBeCloseTo(1)
    expect(fitPageZoom(page, 1000, 240, options)).toBeCloseTo(1)
    expect(fitPageZoom(page, 140, 1000, options)).toBeCloseTo(1)
  })

  it('clamps to the supported range', () => {
    expect(clampZoom(100)).toBe(MAX_ZOOM)
    expect(clampZoom(0)).toBe(MIN_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
  })

  it('steps through the preset levels', () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(1.03, 1)).toBe(1.1)
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
  })

  it('uses 96 CSS px per 72 points at 100%', () => {
    expect(computeLayout([[72, 72]], 1, 0, options).rects[0]!.width).toBe(96)
    expect(PX_PER_POINT).toBeCloseTo(4 / 3)
  })
})

describe('wheelZoomFactor', () => {
  it('follows a trackpad pinch exactly: its fractional deltas add up to -100 ln(scale)', () => {
    // a 1.5x pinch arrives as many small events
    const deltas = Array.from({ length: 20 }, () => (-100 * Math.log(1.5)) / 20 + 1e-9)
    const zoom = deltas.reduce((z, d) => z * wheelZoomFactor(d), 1)
    expect(zoom).toBeCloseTo(1.5, 3)
  })

  it('zooms a mouse wheel notch gently, in and out symmetrically', () => {
    expect(wheelZoomFactor(-100)).toBeCloseTo(1.221, 3)
    expect(wheelZoomFactor(100) * wheelZoomFactor(-100)).toBeCloseTo(1)
  })
})

describe('anchors', () => {
  it('finds the same page spot again after zooming', () => {
    const before = computeLayout(pages(10), 1, 800, options)
    const anchor = anchorAt(before, 400, 1000)!
    expect(anchor.index).toBe(4)
    const after = computeLayout(pages(10), 2.5, 800, options)
    const point = anchorPoint(after, anchor)!
    const rect = after.rects[4]!
    expect((point.x - rect.left) / rect.width).toBeCloseTo(anchor.u)
    expect((point.y - rect.top) / rect.height).toBeCloseTo(anchor.v)
  })

  it('keeps the point under the cursor: zoom then scroll puts it back under the same spot', () => {
    // narrow viewport, so the zoomed pages are wider than it and can scroll sideways
    const viewport = { width: 200, height: 600 }
    const before = computeLayout(pages(10), 1, viewport.width, options)
    const scroll = { left: 0, top: 900 }
    const cursor = { x: 120, y: 250 }
    const anchor = anchorAt(before, scroll.left + cursor.x, scroll.top + cursor.y)!

    const after = computeLayout(pages(10), 3, viewport.width, options)
    const next = scrollForAnchor(
      after,
      anchor,
      cursor.x,
      cursor.y,
      viewport.width,
      viewport.height,
    )!
    const again = anchorAt(after, next.left + cursor.x, next.top + cursor.y)!
    expect(again.index).toBe(anchor.index)
    expect(again.u).toBeCloseTo(anchor.u, 6)
    expect(again.v).toBeCloseTo(anchor.v, 6)
  })

  it('anchors a point in a gap to the nearer page', () => {
    const layout = computeLayout(pages(2), 1, 300, options)
    // page 0 ends at 220, page 1 starts at 230
    expect(anchorAt(layout, 150, 222)!.index).toBe(0)
    expect(anchorAt(layout, 150, 228)!.index).toBe(1)
  })

  it('clamps the scroll to the content', () => {
    const layout = computeLayout(pages(2), 1, 300, options)
    const anchor = { index: 0, u: 0.5, v: 0 }
    expect(scrollForAnchor(layout, anchor, 150, 300, 300, 200)).toEqual({ left: 0, top: 0 })
  })

  it('has no anchor without pages and no point for a page not laid out', () => {
    const empty = computeLayout([], 1, 300, options)
    expect(anchorAt(empty, 0, 0)).toBeNull()
    expect(anchorPoint(empty, { index: 3, u: 0, v: 0 })).toBeNull()
  })
})

describe('bitmapWidth', () => {
  it('renders at the device pixel ratio, rounded up to a step', () => {
    expect(bitmapWidth(500, 1.4, 2)).toBe(1024)
    expect(bitmapWidth(10, 1.4, 1)).toBe(128)
  })

  it('caps the pixel count at high zoom', () => {
    const width = bitmapWidth(20_000, 1.5, 2, 8_000_000)
    expect(width * width * 1.5).toBeLessThanOrEqual(8_000_000)
  })
})
