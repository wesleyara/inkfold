// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { parseTransform, transformPath } from './math-vector'

describe('parseTransform', () => {
  it('composes translate and scale in order', () => {
    expect(parseTransform('translate(10 20) scale(2,-1)')).toEqual([2, 0, 0, -1, 10, 20])
    expect(parseTransform(null)).toEqual([1, 0, 0, 1, 0, 0])
  })
})

describe('transformPath', () => {
  it('moves and scales every point, turning H and V into lines', () => {
    expect(transformPath('M0 0H10V5Z', [2, 0, 0, 2, 1, 1])).toBe('M1 1L21 1L21 11Z')
  })

  it('transforms quadratic and cubic control points', () => {
    expect(transformPath('M0 0Q1 1 2 0C0 1 1 2 2 2', [1, 0, 0, -1, 0, 0])).toBe(
      'M0 0Q1 -1 2 0C0 -1 1 -2 2 -2',
    )
  })

  it('refuses relative commands it cannot place', () => {
    expect(() => transformPath('m0 0l1 1', [1, 0, 0, 1, 0, 0])).toThrow()
  })
})

describe('transformPath smooth curves', () => {
  it('writes S and T as explicit curves with the reflected control point', () => {
    expect(transformPath('M0 0C0 1 1 2 2 2S4 3 5 3', [1, 0, 0, 1, 0, 0])).toBe(
      'M0 0C0 1 1 2 2 2C3 2 4 3 5 3',
    )
    expect(transformPath('M0 0Q1 1 2 0T4 0', [1, 0, 0, 1, 0, 0])).toBe('M0 0Q1 1 2 0Q3 -1 4 0')
  })
})
