import { beforeAll, describe, expect, it } from 'vitest'
import {
  dragPoints,
  flattenPath,
  hitsMark,
  markBounds,
  mapMarkPoints,
  moveMark,
  recolorMark,
  shapeBounds,
  shapePath,
  transformMark,
  TICK_SPACING,
} from './marks'
import type { ShapeObject, TextObject } from './notebook'
import { loadTextMetrics } from './text-metrics'

beforeAll(() => loadTextMetrics())

const shape = (
  extra: Partial<ShapeObject> & Pick<ShapeObject, 'shape' | 'points'>,
): ShapeObject => ({
  id: 's',
  type: 'shape',
  page: 'p',
  color: '#000000',
  width: 2,
  ...extra,
})

const text = (extra: Partial<TextObject> = {}): TextObject => ({
  id: 't',
  type: 'text',
  page: 'p',
  x: 10,
  y: 20,
  width: 100,
  text: 'Hello',
  font: 'sans',
  size: 10,
  color: '#000000',
  ...extra,
})

describe('dragPoints', () => {
  it('keeps the two corners as dragged', () => {
    expect(dragPoints('rect', [10, 10], [50, 30], false)).toEqual([
      [10, 10],
      [50, 30],
    ])
  })

  it('makes a square or a circle with Shift, in the direction of the drag', () => {
    expect(dragPoints('rect', [10, 10], [50, 30], true)[1]).toEqual([50, 50])
    expect(dragPoints('ellipse', [50, 50], [20, 45], true)[1]).toEqual([20, 20])
  })

  it('snaps lines and arrows to 15 degree steps with Shift', () => {
    const [, end] = dragPoints('line', [0, 0], [100, 5], true)
    expect(end[1]).toBeCloseTo(0, 5)
    const [, diagonal] = dragPoints('arrow', [0, 0], [50, 48], true)
    expect(diagonal[0]).toBeCloseTo(diagonal[1], 1)
  })
})

describe('shapePath', () => {
  it('draws a line as two points', () => {
    expect(
      shapePath(
        shape({
          shape: 'line',
          points: [
            [0, 0],
            [10, 5],
          ],
        }),
      ),
    ).toEqual([
      ['M', 0, 0],
      ['L', 10, 5],
    ])
  })

  it('adds an arrowhead at the end of an arrow only', () => {
    const path = shapePath(
      shape({
        shape: 'arrow',
        points: [
          [0, 0],
          [100, 0],
        ],
      }),
    )
    expect(path.slice(0, 2)).toEqual([
      ['M', 0, 0],
      ['L', 100, 0],
    ])
    const head = path.slice(2)
    expect(head).toHaveLength(3)
    // The two barbs lie behind the tip, one on each side of the line.
    const [first, tip, second] = head as unknown as (string | number)[][]
    expect(tip).toEqual(['L', 100, 0])
    expect(first![1] as number).toBeLessThan(100)
    expect((first![2] as number) * (second![2] as number)).toBeLessThan(0)
  })

  it('closes a rectangle and builds an ellipse from four curves', () => {
    const rect = shapePath(
      shape({
        shape: 'rect',
        points: [
          [0, 0],
          [10, 20],
        ],
      }),
    )
    expect(rect[rect.length - 1]).toEqual(['Z'])
    expect(rect).toHaveLength(5)
    const ellipse = shapePath(
      shape({
        shape: 'ellipse',
        points: [
          [0, 0],
          [10, 20],
        ],
      }),
    )
    expect(ellipse.filter((c) => c[0] === 'C')).toHaveLength(4)
    expect(ellipse[0]).toEqual(['M', 10, 10])
  })

  it('draws both axes from the origin, with arrowheads and ticks', () => {
    const path = shapePath(
      shape({
        shape: 'axes',
        points: [
          [10, 100],
          [10 + 5 * TICK_SPACING, 100 - 3 * TICK_SPACING],
        ],
      }),
    )
    // Two axes (M + L each), two heads, then ticks (M + L each).
    const moves = path.filter((c) => c[0] === 'M')
    expect(moves.length).toBeGreaterThan(4)
    expect(path[0]).toEqual(['M', 10, 100])
    expect(path[1]).toEqual(['L', 10 + 5 * TICK_SPACING, 100])
  })

  it('goes through every anchor of a smooth curve and closes it when asked', () => {
    const points: [number, number][] = [
      [0, 0],
      [50, 40],
      [100, 0],
      [150, 40],
    ]
    const open = shapePath(shape({ shape: 'curve', points }))
    expect(open.filter((c) => c[0] === 'C').map((c) => [c[5], c[6]])).toEqual(points.slice(1))
    const closed = shapePath(shape({ shape: 'curve', points, closed: true }))
    expect(closed.filter((c) => c[0] === 'C')).toHaveLength(4)
    expect(closed[closed.length - 1]).toEqual(['Z'])
  })

  it('keeps a polygon straight, open unless closed', () => {
    const points: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ]
    expect(shapePath(shape({ shape: 'polygon', points })).map((c) => c[0])).toEqual(['M', 'L', 'L'])
    expect(shapePath(shape({ shape: 'polygon', points, closed: true })).map((c) => c[0])).toEqual([
      'M',
      'L',
      'L',
      'Z',
    ])
  })
})

describe('flattenPath and bounds', () => {
  it('cuts curves into short segments', () => {
    const lines = flattenPath(
      shapePath(
        shape({
          shape: 'ellipse',
          points: [
            [0, 0],
            [10, 10],
          ],
        }),
      ),
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]!.length).toBeGreaterThan(40)
  })

  it('includes the line width in the bounds', () => {
    const box = shapeBounds(
      shape({
        shape: 'rect',
        width: 4,
        points: [
          [10, 10],
          [30, 20],
        ],
      }),
    )
    expect(box).toEqual({ x: 8, y: 8, width: 24, height: 14 })
  })

  it('takes the height of a text from the lines it wraps into', () => {
    const one = markBounds(text({ text: 'Hi' }))
    const two = markBounds(text({ text: 'Hi\nthere' }))
    expect(two.height).toBeCloseTo(one.height * 2)
    expect(one.width).toBe(100)
  })
})

describe('hitsMark', () => {
  const rect = shape({
    shape: 'rect',
    points: [
      [10, 10],
      [50, 50],
    ],
  })

  it('hits the outline, not the inside', () => {
    expect(hitsMark(rect, [10, 30], [10, 30], 1)).toBe(true)
    expect(hitsMark(rect, [30, 30], [30, 30], 1)).toBe(false)
  })

  it('hits when the eraser path crosses the shape', () => {
    expect(hitsMark(rect, [0, 30], [60, 30], 1)).toBe(true)
    expect(hitsMark(rect, [0, 0], [5, 0], 1)).toBe(false)
  })

  it('hits a text anywhere in its box', () => {
    expect(hitsMark(text(), [50, 22], [50, 22], 0)).toBe(true)
    expect(hitsMark(text(), [200, 22], [200, 22], 0)).toBe(false)
  })
})

describe('changing marks', () => {
  it('maps a shape from one box to another and scales its width', () => {
    const from = { x: 0, y: 0, width: 100, height: 100 }
    const to = { x: 50, y: 50, width: 200, height: 200 }
    const next = transformMark(
      shape({
        shape: 'line',
        points: [
          [0, 0],
          [100, 100],
        ],
      }),
      from,
      to,
    )
    expect(next.points).toEqual([
      [50, 50],
      [250, 250],
    ])
    expect(next.width).toBe(4)
    expect(next.id).toBe('s')
  })

  it('scales a text box: width follows the box, size the mean scale', () => {
    const next = transformMark(
      text({ x: 0, y: 0, width: 100, size: 10 }),
      { x: 0, y: 0, width: 100, height: 20 },
      { x: 10, y: 10, width: 200, height: 40 },
    )
    expect(next).toMatchObject({ x: 10, y: 10, width: 200, size: 20 })
  })

  it('recolors, drops transparency and moves', () => {
    expect(
      recolorMark(
        shape({
          shape: 'line',
          points: [
            [0, 0],
            [1, 1],
          ],
        }),
        '#ff0000aa',
      ).color,
    ).toBe('#ff0000')
    expect(moveMark(text(), 5, -5)).toMatchObject({ x: 15, y: 15 })
    expect(
      moveMark(
        shape({
          shape: 'line',
          points: [
            [0, 0],
            [1, 1],
          ],
        }),
        2,
        3,
      ).points,
    ).toEqual([
      [2, 3],
      [3, 4],
    ])
  })

  it('moves only the middle of a text box when the page turns', () => {
    const turned = mapMarkPoints(text({ x: 0, y: 0, width: 100 }), ([x, y]) => [y, x])
    expect(turned.width).toBe(100)
    expect(turned.type).toBe('text')
  })
})
