import { describe, expect, it } from 'vitest'
import { formatPageRange, parsePageRange } from './page-range'

describe('parsePageRange', () => {
  it.each([
    ['3', [3]],
    ['3, 7-9', [3, 7, 8, 9]],
    ['7-9,3', [3, 7, 8, 9]],
    [' 1 ,  2 - 4 ', [1, 2, 3, 4]],
    ['2–3', [2, 3]],
    ['5-5', [5]],
    ['1-3, 2-4', [1, 2, 3, 4]],
    ['', []],
    ['  ', []],
    ['3,', [3]],
    [',,1,,', [1]],
    ['1-10', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
  ])('parses %j', (text, pages) => {
    expect(parsePageRange(text, 10)).toEqual({ ok: true, pages })
  })

  it.each([
    ['a', 'a'],
    ['3, x', 'x'],
    ['1-', '1-'],
    ['-2', '-2'],
    ['1-2-3', '1-2-3'],
    ['1.5', '1.5'],
    ['1 2', '1 2'],
  ])('rejects %j as a syntax error', (text, part) => {
    expect(parsePageRange(text, 10)).toEqual({ ok: false, error: { code: 'syntax', part } })
  })

  it.each([
    ['0', '0'],
    ['11', '11'],
    ['2, 9-12', '9-12'],
    ['0-3', '0-3'],
  ])('rejects %j as out of range for 10 pages', (text, part) => {
    expect(parsePageRange(text, 10)).toEqual({ ok: false, error: { code: 'out-of-range', part } })
  })

  it('rejects a reversed range', () => {
    expect(parsePageRange('9-7', 10)).toEqual({
      ok: false,
      error: { code: 'reversed', part: '9-7' },
    })
  })

  it('reports the first wrong part', () => {
    expect(parsePageRange('x, 99', 10)).toMatchObject({ error: { part: 'x' } })
  })
})

describe('formatPageRange', () => {
  it.each([
    [[], ''],
    [[4], '4'],
    [[1, 3, 4, 5], '1, 3-5'],
    [[9, 8, 7, 3, 3], '3, 7-9'],
    [[1, 2, 4, 5, 7], '1-2, 4-5, 7'],
  ])('formats %j', (pages, text) => {
    expect(formatPageRange(pages)).toBe(text)
  })

  it('round-trips through the parser', () => {
    const pages = [2, 3, 4, 8, 10]
    expect(parsePageRange(formatPageRange(pages), 10)).toEqual({ ok: true, pages })
  })
})
