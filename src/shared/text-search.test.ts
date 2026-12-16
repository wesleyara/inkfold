import { describe, expect, it } from 'vitest'
import { buildIndex, findMatches, matchRects, normalizeQuery, type TextRun } from './text-search'

/** A horizontal run 10 points per character, its baseline at `y`. */
const run = (text: string, eol = false, x = 0, y = 100): TextRun => ({
  text,
  origin: [x, y],
  along: [text.length * 10, 0],
  up: [0, -10],
  eol,
})

const find = (runs: TextRun[], query: string) => {
  const index = buildIndex(runs)
  return findMatches(index, normalizeQuery(query)).map((m) => matchRects(runs, index, m))
}

describe('text search', () => {
  it('ignores case, accents, ligatures and extra spaces', () => {
    expect(find([run('A  QUESTÃO número')], ' questao   Numero ')).toHaveLength(1)
    expect(find([run('ﬁnal')], 'final')).toHaveLength(1)
  })

  it('finds every match without overlaps', () => {
    expect(find([run('aaaa')], 'aa')).toHaveLength(2)
    expect(find([run('abc')], '')).toEqual([])
  })

  it('matches across runs and lines, with a box per run', () => {
    expect(find([run('hello wo'), run('rld', false, 80)], 'world')[0]).toHaveLength(2)
    expect(
      find([run('first line', true), run('second', false, 0, 120)], 'line second'),
    ).toHaveLength(1)
  })

  it('joins words split by a hyphen at the end of a line', () => {
    expect(find([run('exam-', true), run('ple', false, 0, 120)], 'example')[0]).toHaveLength(2)
    expect(find([run('exam­'), run('', true), run('ple')], 'example')).toHaveLength(1)
    expect(find([run('1 -', true), run('2')], '1 - 2')).toHaveLength(1)
  })

  it('places a box around part of a run', () => {
    const [rects] = find([run('abcd', false, 5)], 'bc')
    const [x, y, width, height] = rects![0]!
    expect(x).toBeCloseTo(15)
    expect(width).toBeCloseTo(20)
    expect(y).toBeCloseTo(91)
    expect(height).toBeCloseTo(11.2)
  })
})
