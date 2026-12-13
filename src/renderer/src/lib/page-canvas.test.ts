import { describe, expect, it } from 'vitest'
import { pageTransform, rotatedSize } from './page-canvas'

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
