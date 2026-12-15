import { describe, expect, it } from 'vitest'
import type { Point } from './ink'
import {
  handlePoint,
  objectAt,
  objectBounds,
  objectsBounds,
  objectsInPolygon,
  placeObjects,
  recolorObject,
  transformObjects,
  moveBounds,
  placeStrokes,
  pointInPolygon,
  recolorStroke,
  rectPolygon,
  resizeBounds,
  selectionHit,
  strokeAt,
  strokeBounds,
  strokesInPolygon,
  transformStrokes,
} from './lasso'
import type { ImageObject, ShapeObject, StrokeObject, TextObject } from './notebook'

const stroke = (id: string, points: [number, number][], extra = {}): StrokeObject => ({
  id,
  type: 'stroke',
  page: 'p',
  tool: 'pen',
  color: '#000000',
  width: 2,
  points: points.map(([x, y]) => [x, y, 0.5]),
  ...extra,
})

/** A square with a notch cut from the top, shaped like a U. */
const U: Point[] = [
  [0, 0],
  [3, 0],
  [3, 7],
  [7, 7],
  [7, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]

describe('lasso hit test', () => {
  it('follows a concave outline', () => {
    expect(pointInPolygon([1, 1], U)).toBe(true)
    expect(pointInPolygon([5, 8], U)).toBe(true)
    expect(pointInPolygon([5, 3], U)).toBe(false)
    expect(pointInPolygon([11, 5], U)).toBe(false)
  })

  it('uses the even-odd rule when the lasso crosses itself', () => {
    const bow: Point[] = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ]
    expect(pointInPolygon([1, 5], bow)).toBe(true)
    expect(pointInPolygon([9, 5], bow)).toBe(true)
    expect(pointInPolygon([5, 1], bow)).toBe(false)
  })

  it('selects a stroke with at least half of its points inside', () => {
    const box = rectPolygon([0, 0], [10, 10])
    const half = stroke('half', [
      [5, 5],
      [15, 5],
    ])
    const mostlyOut = stroke('out', [
      [5, 5],
      [15, 5],
      [20, 5],
    ])
    const dot = stroke('dot', [[2, 2]])
    expect(strokesInPolygon([half, mostlyOut, dot], box).map((s) => s.id)).toEqual(['half', 'dot'])
    expect(strokesInPolygon([dot], [[0, 0]])).toEqual([])
  })

  it('takes the rectangle dragged in any direction', () => {
    const dot = stroke('dot', [[2, 2]])
    expect(strokesInPolygon([dot], rectPolygon([10, 10], [0, 0]))).toHaveLength(1)
  })

  it('picks the topmost stroke under a tap', () => {
    const under = stroke('under', [
      [0, 0],
      [10, 0],
    ])
    const over = stroke('over', [
      [5, -5],
      [5, 5],
    ])
    expect(strokeAt([under, over], [5, 0], 1)?.id).toBe('over')
    expect(strokeAt([under, over], [1, 0], 1)?.id).toBe('under')
    expect(strokeAt([under, over], [1, 9], 1)).toBeNull()
  })
})

describe('selection box', () => {
  const bounds = { x: 10, y: 10, width: 40, height: 20 }
  const page: [number, number] = [100, 100]

  it('includes the line width', () => {
    const s = stroke('a', [
      [10, 10],
      [20, 30],
    ])
    expect(strokeBounds([s])).toEqual({ x: 9, y: 9, width: 12, height: 22 })
    expect(strokeBounds([])).toBeNull()
  })

  it('tells handles from the inside and the outside', () => {
    expect(selectionHit(bounds, [10, 10], 3)).toBe('nw')
    expect(selectionHit(bounds, [51, 20], 3)).toBe('e')
    expect(selectionHit(bounds, [30, 20], 3)).toBe('move')
    expect(selectionHit(bounds, [80, 80], 3)).toBeNull()
    expect(handlePoint(bounds, 's')).toEqual([30, 30])
  })

  it('moves a thin selection from its middle, and still resizes it from an end', () => {
    const line = { x: 10, y: 10, width: 100, height: 2 }
    expect(selectionHit(line, [60, 11], 8)).toBe('move')
    expect(selectionHit(line, [108, 11], 8)).toBe('e')
    expect(selectionHit(line, [60, 14], 8)).toBe('s')
  })

  it('moves and stays on the page', () => {
    expect(moveBounds(bounds, 5, -5, page)).toMatchObject({ x: 15, y: 5 })
    expect(moveBounds(bounds, -50, 200, page)).toMatchObject({ x: 0, y: 80 })
  })

  it('keeps the proportions from a corner and stretches from a side', () => {
    expect(resizeBounds(bounds, 'se', [90, 30], page)).toEqual({
      x: 10,
      y: 10,
      width: 80,
      height: 40,
    })
    expect(resizeBounds(bounds, 'e', [90, 90], page)).toEqual({
      x: 10,
      y: 10,
      width: 80,
      height: 20,
    })
    expect(resizeBounds(bounds, 'nw', [30, 20], page)).toEqual({
      x: 30,
      y: 20,
      width: 20,
      height: 10,
    })
  })

  it('never flips or leaves the page', () => {
    const tiny = resizeBounds(bounds, 'e', [0, 0], page)
    expect(tiny.width).toBe(4)
    expect(tiny.x).toBe(10)
    const huge = resizeBounds(bounds, 'se', [1000, 1000], page)
    expect(huge).toEqual({ x: 10, y: 10, width: 90, height: 45 })
  })
})

describe('changing strokes', () => {
  const s = stroke('a', [
    [10, 10],
    [20, 20],
  ])

  it('maps points from one box to another, keeping the id', () => {
    const [moved] = transformStrokes(
      [s],
      { x: 10, y: 10, width: 10, height: 10 },
      { x: 0, y: 0, width: 20, height: 20 },
    )
    expect(moved).toMatchObject({ id: 'a', width: 4 })
    expect(moved!.points).toEqual([
      [0, 0, 0.5],
      [20, 20, 0.5],
    ])
    expect(s.points[0]).toEqual([10, 10, 0.5])
  })

  it('recolors, keeping the highlighter transparent', () => {
    expect(recolorStroke(s, '#ff0000').color).toBe('#ff0000')
    const marker = stroke('h', [[0, 0]], { tool: 'highlighter', color: '#ffe0668c' })
    expect(recolorStroke(marker, '#9cd3ff').color).toBe('#9cd3ff8c')
  })

  it('pastes with the same look on a page turned differently', () => {
    // Shown on the source turned 90°: the horizontal line reads as vertical.
    const line = stroke('l', [
      [40, 50],
      [60, 50],
    ])
    const [placed] = placeStrokes(
      [line],
      { size: [100, 100], rotation: 90 },
      { size: [200, 200], rotation: 0 },
    )
    expect(placed!.points).toEqual([
      [100, 90, 0.5],
      [100, 110, 0.5],
    ])
  })

  it('offsets a paste and keeps it on the page', () => {
    const frame = { size: [100, 100] as [number, number], rotation: 0 as const }
    expect(placeStrokes([s], frame, frame, 12)[0]!.points[0]).toEqual([22, 22, 0.5])
    const small = { size: [15, 15] as [number, number], rotation: 0 as const }
    const box = strokeBounds(placeStrokes([s], frame, small))!
    expect(box.x).toBeGreaterThanOrEqual(-0.1)
    expect(box.x + box.width).toBeLessThanOrEqual(15.1)
  })
})

describe('any selectable object', () => {
  const line: ShapeObject = {
    id: 'line',
    type: 'shape',
    page: 'p',
    shape: 'line',
    color: '#000000',
    width: 2,
    points: [
      [10, 10],
      [50, 10],
    ],
  }
  const box: TextObject = {
    id: 'text',
    type: 'text',
    page: 'p',
    x: 60,
    y: 60,
    width: 80,
    text: 'Hi',
    font: 'sans',
    size: 10,
    color: '#112233',
  }
  const ink = stroke('ink', [
    [20, 20],
    [30, 30],
  ])

  it('takes the box around strokes, shapes and text together', () => {
    const all = objectsBounds([ink, line, box])!
    expect(all.x).toBeLessThanOrEqual(9)
    expect(all.y).toBeLessThanOrEqual(9)
    expect(all.x + all.width).toBeGreaterThanOrEqual(140)
    expect(objectsBounds([])).toBeNull()
  })

  it('catches shapes and text with the lasso when most of them is inside', () => {
    const around = rectPolygon([0, 0], [100, 100])
    expect(objectsInPolygon([ink, line, box], around).map((o) => o.id)).toEqual(['ink', 'line'])
    expect(objectsInPolygon([line, box], rectPolygon([0, 0], [200, 200])).map((o) => o.id)).toEqual(
      ['line', 'text'],
    )
  })

  it('taps the topmost object under the pointer', () => {
    expect(objectAt([ink, line, box], [30, 10], 2)?.id).toBe('line')
    expect(objectAt([ink, line, box], [100, 65], 2)?.id).toBe('text')
    expect(objectAt([ink, line, box], [200, 200], 2)).toBeNull()
  })

  it('moves and resizes every kind with the same box mapping', () => {
    const from = { x: 0, y: 0, width: 100, height: 100 }
    const to = { x: 10, y: 10, width: 200, height: 200 }
    const [a, b, c] = transformObjects([ink, line, box], from, to)
    expect((a as StrokeObject).points[0]!.slice(0, 2)).toEqual([50, 50])
    expect((b as ShapeObject).points[0]).toEqual([30, 30])
    expect(c as TextObject).toMatchObject({ x: 130, y: 130, width: 160, size: 20 })
  })

  it('recolors a text or shape without touching transparency rules of strokes', () => {
    expect(recolorObject(line, '#ff0000').color).toBe('#ff0000')
    expect(recolorObject(box, '#00ff00').color).toBe('#00ff00')
    const marker = stroke('m', [[1, 1]], { tool: 'highlighter', color: '#ffe0668c' })
    expect(recolorObject(marker, '#00ff00').color).toBe('#00ff008c')
  })

  it('places shapes and text on another page, keeping them on it', () => {
    const source = { size: [200, 100] as [number, number], rotation: 0 as const }
    const [placed] = placeObjects([line], source, source, 12)
    expect((placed as ShapeObject).points[0]).toEqual([22, 22])
    const tall = { size: [100, 300] as [number, number], rotation: 0 as const }
    const [fitted] = placeObjects([box], source, tall)
    expect((fitted as TextObject).x).toBeGreaterThanOrEqual(0)
    expect((fitted as TextObject).x + (fitted as TextObject).width).toBeLessThanOrEqual(100)
  })
})

describe('pictures', () => {
  const picture: ImageObject = {
    id: 'pic',
    type: 'image',
    page: 'p',
    asset: 'a'.repeat(64),
    mime: 'image/png',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  }

  it('is caught by a tap anywhere in its box, and under what is drawn over it', () => {
    expect(objectAt([picture], [200, 150], 2)?.id).toBe('pic')
    expect(objectAt([picture], [301, 150], 2)?.id).toBe('pic')
    expect(objectAt([picture], [400, 150], 2)).toBeNull()
  })

  it('is caught by a lasso around it', () => {
    const around: Point[] = [
      [90, 90],
      [310, 90],
      [310, 210],
      [90, 210],
    ]
    expect(objectsInPolygon([picture], around)).toEqual([picture])
    expect(
      objectsInPolygon(
        [picture],
        [
          [0, 0],
          [20, 0],
          [20, 20],
        ],
      ),
    ).toEqual([])
  })

  it('moves and resizes with its box, and has no color to change', () => {
    expect(objectBounds(picture)).toEqual({ x: 100, y: 100, width: 200, height: 100 })
    const [moved] = transformObjects(
      [picture],
      { x: 100, y: 100, width: 200, height: 100 },
      { x: 150, y: 120, width: 400, height: 200 },
    )
    expect(moved).toMatchObject({ x: 150, y: 120, width: 400, height: 200, asset: picture.asset })
    expect(recolorObject(picture, '#ff0000')).toBe(picture)
  })
})
