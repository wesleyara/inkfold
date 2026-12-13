import { describe, expect, it } from 'vitest'
import {
  erase,
  eraseArea,
  highlighterBlend,
  hitsStroke,
  inkPoint,
  replaceStrokes,
  strokeOutline,
} from './ink'
import type { StrokeObject, StrokePoint } from './notebook'

const stroke = (points: StrokePoint[], extra: Partial<StrokeObject> = {}): StrokeObject => ({
  id: 's',
  type: 'stroke',
  page: 'p',
  tool: 'pen',
  color: '#000000',
  width: 2,
  points,
  ...extra,
})

/** A horizontal stroke from x = 0 to x = 100, stored as just its two ends. */
const line = stroke(
  [
    [0, 0, 0.2],
    [100, 0, 0.8],
  ],
  // The highlighter's width does not depend on pressure, which keeps the distances round.
  { tool: 'highlighter' },
)

const ids = (): (() => string) => {
  let n = 0
  return () => `n${(n += 1)}`
}

/** Height of the outline of a horizontal stroke at its middle. */
function thickness(s: StrokeObject): number {
  const ys = strokeOutline(s)
    .filter(([x]) => x > 30 && x < 70)
    .map(([, y]) => y)
  return Math.max(...ys) - Math.min(...ys)
}

const sampled = (pressure: number, extra: Partial<StrokeObject> = {}): StrokeObject =>
  stroke(
    Array.from({ length: 41 }, (_, i): StrokePoint => [i * 2.5, 0, pressure]),
    { width: 10, ...extra },
  )

describe('strokeOutline', () => {
  it('makes pen strokes wider with more pressure', () => {
    expect(thickness(sampled(1))).toBeGreaterThan(thickness(sampled(0.5)))
    expect(thickness(sampled(0.5))).toBeGreaterThan(thickness(sampled(0.1)))
    expect(thickness(sampled(0.5))).toBeCloseTo(10, 0)
  })

  it('keeps highlighter strokes at their width whatever the pressure', () => {
    const light = thickness(sampled(0.1, { tool: 'highlighter' }))
    expect(thickness(sampled(1, { tool: 'highlighter' }))).toBeCloseTo(light, 5)
  })

  it('draws a single point as a dot', () => {
    expect(strokeOutline(stroke([[5, 5, 0.5]])).length).toBeGreaterThan(2)
  })
})

describe('highlighterBlend', () => {
  it('darkens light paper and lightens dark paper', () => {
    expect(highlighterBlend()).toBe('multiply')
    expect(highlighterBlend('#fff8e1')).toBe('multiply')
    expect(highlighterBlend('#23272f')).toBe('screen')
  })
})

describe('inkPoint', () => {
  it('rounds coordinates and keeps the pressure between 0 and 1', () => {
    expect(inkPoint(1.23456, 2.00001, 1.4)).toEqual([1.23, 2, 1])
  })
})

describe('hitsStroke', () => {
  it('hits between two points far apart, counting the stroke width', () => {
    // radius 3 + half of width 2
    expect(hitsStroke(line, [50, 4], [50, 4], 3)).toBe(true)
    expect(hitsStroke(line, [50, 4.1], [50, 4.1], 3)).toBe(false)
  })

  it('hits a stroke the eraser jumped across between two events', () => {
    expect(hitsStroke(line, [50, -40], [50, 40], 1)).toBe(true)
    expect(hitsStroke(line, [150, -40], [150, 40], 1)).toBe(false)
  })

  it('reaches as far as the ink of a pressed pen goes', () => {
    const points: StrokePoint[] = [
      [0, 0, 1],
      [100, 0, 1],
    ]
    // at full pressure the pen draws 1.6 times its width
    const heavy = stroke(points, { width: 10 })
    expect(hitsStroke(heavy, [50, 10], [50, 10], 2)).toBe(true)
    expect(hitsStroke(heavy, [50, 10.1], [50, 10.1], 2)).toBe(false)
    const flat = stroke(points, { width: 10, tool: 'highlighter' })
    expect(hitsStroke(flat, [50, 7.1], [50, 7.1], 2)).toBe(false)
  })

  it('hits a dot', () => {
    const dot = stroke([[10, 10, 0.5]])
    expect(hitsStroke(dot, [10, 13], [10, 13], 2)).toBe(true)
    expect(hitsStroke(dot, [10, 20], [10, 20], 2)).toBe(false)
  })
})

describe('eraseArea', () => {
  it('cuts a hole out of the middle, interpolating the ends and their pressure', () => {
    const pieces = eraseArea(line, [50, 0], [50, 0], 4, ids())!
    expect(pieces.map((p) => p.id)).toEqual(['n1', 'n2'])
    expect(pieces[0]!.points).toEqual([
      [0, 0, 0.2],
      [45, 0, 0.47],
    ])
    expect(pieces[1]!.points).toEqual([
      [55, 0, 0.53],
      [100, 0, 0.8],
    ])
    expect(pieces[0]).toMatchObject({ page: 'p', color: '#000000', width: 2, tool: 'highlighter' })
  })

  it('trims an end', () => {
    const pieces = eraseArea(line, [0, 0], [0, 0], 4, ids())!
    expect(pieces).toHaveLength(1)
    expect(pieces[0]!.points[0]![0]).toBeCloseTo(5, 1)
    expect(pieces[0]!.points[1]).toEqual([100, 0, 0.8])
  })

  it('cuts across several points', () => {
    const many = stroke(Array.from({ length: 11 }, (_, i): StrokePoint => [i * 10, 0, 0.5]))
    const pieces = eraseArea(many, [20, 0], [60, 0], 4, ids())!
    expect(pieces.map((p) => [p.points[0]![0], p.points.at(-1)![0]])).toEqual([
      [0, 15],
      [65, 100],
    ])
  })

  it('removes a stroke that is entirely under the eraser', () => {
    expect(eraseArea(line, [0, 0], [100, 0], 4, ids())).toEqual([])
    expect(eraseArea(stroke([[1, 1, 0.5]]), [1, 1], [1, 1], 4, ids())).toEqual([])
  })

  it('leaves a stroke it does not touch', () => {
    expect(eraseArea(line, [50, 30], [60, 30], 4, ids())).toBeNull()
  })
})

describe('erase', () => {
  const other = stroke(
    [
      [0, 50, 0.5],
      [100, 50, 0.5],
    ],
    { id: 'o' },
  )

  it('removes whole strokes in stroke mode', () => {
    expect(erase([line, other], [50, 0], [50, 0], 4, 'stroke')).toEqual([other])
  })

  it('puts the pieces where the stroke was in area mode', () => {
    const left = erase([line, other], [50, 0], [50, 0], 4, 'area', ids())
    expect(left.map((s) => s.id)).toEqual(['n1', 'n2', 'o'])
  })

  it('returns the same array when nothing is touched', () => {
    const list = [line, other]
    expect(erase(list, [50, 25], [50, 25], 4, 'area')).toBe(list)
  })
})

describe('replaceStrokes', () => {
  it('swaps each erased stroke for its pieces, keeping drawing order', () => {
    const a = stroke([[0, 0, 0.5]], { id: 'a' })
    const b = stroke([[0, 0, 0.5]], { id: 'b' })
    const c = stroke([[0, 0, 0.5]], { id: 'c' })
    const piece = stroke([[0, 0, 0.5]], { id: 'b1' })
    const result = replaceStrokes(
      [a, b, c],
      new Map([
        ['a', []],
        ['b', [piece]],
      ]),
    )
    expect(result.map((o) => o.id)).toEqual(['b1', 'c'])
  })
})
