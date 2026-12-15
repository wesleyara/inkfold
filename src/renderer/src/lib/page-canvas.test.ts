import { beforeAll, describe, expect, it } from 'vitest'
import { shapePath } from '@shared/marks'
import type { ShapeObject, StrokeObject, TextObject } from '@shared/notebook'
import { lineBaseline, textLayout } from '@shared/text'
import { loadTextMetrics } from '@shared/text-metrics'
import {
  drawInk,
  drawMarks,
  fromPagePoint,
  pageTransform,
  rotatedSize,
  toPagePoint,
} from './page-canvas'

/** Applies the recorded translate/rotate calls to a point, like a canvas would. */
function recorder() {
  const ops: (['t', number, number] | ['r', number])[] = []
  return {
    ctx: {
      translate: (x: number, y: number) => void ops.push(['t', x, y]),
      rotate: (a: number) => void ops.push(['r', a]),
    },
    apply([x, y]: [number, number]): [number, number] {
      let p: [number, number] = [x, y]
      for (const op of [...ops].reverse()) {
        if (op[0] === 't') p = [p[0] + op[1], p[1] + op[2]]
        else {
          const [c, s] = [Math.cos(op[1]), Math.sin(op[1])]
          p = [p[0] * c - p[1] * s, p[0] * s + p[1] * c]
        }
      }
      return [Math.round(p[0] * 1000) / 1000 + 0, Math.round(p[1] * 1000) / 1000 + 0]
    },
  }
}

describe('rotatedSize', () => {
  it('swaps width and height for quarter turns', () => {
    expect(rotatedSize([100, 200], 0)).toEqual([100, 200])
    expect(rotatedSize([100, 200], 90)).toEqual([200, 100])
    expect(rotatedSize([100, 200], 180)).toEqual([100, 200])
    expect(rotatedSize([100, 200], 270)).toEqual([200, 100])
  })
})

describe('pageTransform', () => {
  it('maps page points onto the canvas unchanged when not rotated', () => {
    const r = recorder()
    const scale = pageTransform(r.ctx, [100, 200], 0, 200, 400)
    expect(scale).toBe(2)
    expect(r.apply([0, 0])).toEqual([0, 0])
    expect(r.apply([100 * scale, 200 * scale])).toEqual([200, 400])
  })

  it('turns the page a quarter clockwise: its top left corner goes to the top right', () => {
    const r = recorder()
    const scale = pageTransform(r.ctx, [100, 200], 90, 400, 200)
    expect(scale).toBe(2)
    expect(r.apply([0, 0])).toEqual([400, 0])
    expect(r.apply([100 * scale, 200 * scale])).toEqual([0, 200])
  })
})

describe('toPagePoint', () => {
  it.each([0, 90, 180, 270])('undoes pageTransform for a page turned %i degrees', (rotation) => {
    const size: [number, number] = [100, 200]
    const [shownWidth, shownHeight] = rotatedSize(size, rotation)
    const r = recorder()
    const scale = pageTransform(r.ctx, size, rotation, shownWidth * 3, shownHeight * 3)
    const [x, y] = r.apply([20 * scale, 50 * scale])
    const [px, py] = toPagePoint(x, y, size, rotation, shownWidth * 3, shownHeight * 3)
    expect(px).toBeCloseTo(20, 6)
    expect(py).toBeCloseTo(50, 6)
  })

  it('keeps points inside the page', () => {
    expect(toPagePoint(-10, 999, [100, 200], 0, 100, 200)).toEqual([0, 200])
  })
})

describe('fromPagePoint', () => {
  it.each([0, 90, 180, 270])('lands where pageTransform draws, turned %i degrees', (rotation) => {
    const size: [number, number] = [100, 200]
    const [shownWidth, shownHeight] = rotatedSize(size, rotation)
    const r = recorder()
    const scale = pageTransform(r.ctx, size, rotation, shownWidth * 3, shownHeight * 3)
    const [x, y] = r.apply([20 * scale, 50 * scale])
    const [px, py] = fromPagePoint([20, 50], size, rotation, shownWidth * 3, shownHeight * 3)
    expect(px).toBeCloseTo(x, 2)
    expect(py).toBeCloseTo(y, 2)
  })
})

describe('drawInk', () => {
  const stroke = (tool: 'pen' | 'highlighter', color: string): StrokeObject => ({
    id: color,
    type: 'stroke',
    page: 'p',
    tool,
    color,
    width: 4,
    points: [
      [0, 0, 0.5],
      [10, 10, 0.5],
    ],
  })

  it('draws highlighters first, blended with the paper, then the pen on top', () => {
    const fills: [string, string][] = []
    const ctx = {
      fillStyle: '',
      globalCompositeOperation: 'source-over' as GlobalCompositeOperation,
      beginPath: () => {},
      moveTo: () => {},
      quadraticCurveTo: () => {},
      closePath: () => {},
      fill() {
        fills.push([String(this.fillStyle), this.globalCompositeOperation])
      },
    }
    const strokes = [stroke('pen', '#000000'), stroke('highlighter', '#ffe0668c')]
    drawInk(ctx, strokes, 1)
    expect(fills).toEqual([
      ['#ffe0668c', 'multiply'],
      ['#000000', 'source-over'],
    ])
    fills.length = 0
    drawInk(ctx, strokes, 1, '#23272f')
    expect(fills[0]).toEqual(['#ffe0668c', 'screen'])
  })
})

describe('drawMarks', () => {
  beforeAll(() => loadTextMetrics())

  /** A context that records every call. */
  function recording() {
    const calls: [string, ...unknown[]][] = []
    const ctx = new Proxy(
      {},
      {
        get:
          (_target, name: string) =>
          (...args: unknown[]) =>
            void calls.push([name, ...args]),
        set: (_target, name: string, value: unknown) => {
          calls.push(['set:' + name, value])
          return true
        },
      },
    ) as unknown as Parameters<typeof drawMarks>[0]
    return { ctx, calls }
  }

  const shape: ShapeObject = {
    id: 's',
    type: 'shape',
    page: 'p',
    shape: 'ellipse',
    color: '#c0392b',
    width: 3,
    points: [
      [10, 10],
      [110, 60],
    ],
  }
  const text: TextObject = {
    id: 't',
    type: 'text',
    page: 'p',
    x: 12,
    y: 40,
    width: 60,
    text: 'one two three four',
    font: 'serif',
    size: 12,
    color: '#1d2330',
  }

  it('strokes the same path the export writes, scaled', () => {
    const { ctx, calls } = recording()
    drawMarks(ctx, [shape], 2)
    expect(calls).toContainEqual(['set:strokeStyle', '#c0392b'])
    expect(calls).toContainEqual(['set:lineWidth', 6])
    const path = shapePath(shape)
    const drawn = calls.filter(([name]) =>
      ['moveTo', 'lineTo', 'bezierCurveTo', 'closePath'].includes(name!),
    )
    expect(drawn).toHaveLength(path.length)
    expect(drawn[1]).toEqual(['bezierCurveTo', ...path[1]!.slice(1).map((n) => (n as number) * 2)])
    expect(calls.at(-1)).toEqual(['stroke'])
  })

  it('writes each wrapped line where the export puts it', () => {
    const { ctx, calls } = recording()
    drawMarks(ctx, [text], 1)
    const lines = textLayout(text).lines
    expect(lines.length).toBeGreaterThan(1)
    const written = calls.filter(([name]) => name === 'fillText')
    expect(written).toEqual(lines.map((line, i) => ['fillText', line, 12, lineBaseline(text, i)]))
    expect(calls).toContainEqual(['set:fillStyle', '#1d2330'])
  })

  it('skips empty text', () => {
    const { ctx, calls } = recording()
    drawMarks(ctx, [{ ...text, text: '  ' }], 1)
    expect(calls.filter(([name]) => name === 'fillText')).toEqual([])
  })
})
