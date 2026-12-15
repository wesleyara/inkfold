import { describe, expect, it } from 'vitest'

import { parseMathSvg, parseTransform, transformPath } from './math-vector'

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

describe('parseMathSvg', () => {
  const parse = (markup: string): Document =>
    new DOMParser().parseFromString(markup, 'image/svg+xml')
  const svg = (inner: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -800 1000 1000">${inner}</svg>`

  it('flattens paths and rectangles into one space, origin at the top left', () => {
    const math = parseMathSvg(
      svg(
        '<g transform="scale(1,-1)"><path d="M0 0L100 0L100 100Z"/><rect x="0" y="0" width="50" height="10"/></g>',
      ),
      parse,
    )
    expect(math).toMatchObject({ width: 1000, height: 1000, baseline: 800 })
    expect(math.paths).toEqual(['M0 800L100 800L100 700Z', 'M0 800L50 800L50 790L0 790Z'])
  })

  it('refuses live text, which has no outline to draw', () => {
    expect(() => parseMathSvg(svg('<text>média</text>'), parse)).toThrow(/text/)
  })
})
