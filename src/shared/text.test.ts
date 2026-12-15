import { beforeAll, describe, expect, it } from 'vitest'
import { layoutText, lineBaseline, LINE_HEIGHT, textLayout } from './text'
import { loadTextMetrics, pdfText } from './text-metrics'

beforeAll(() => loadTextMetrics())

describe('layoutText', () => {
  it('keeps short text on one line and honors newlines and blank lines', () => {
    expect(layoutText('Hello', 200, 'sans', 12)).toEqual(['Hello'])
    expect(layoutText('a\n\nb', 200, 'sans', 12)).toEqual(['a', '', 'b'])
    expect(layoutText('', 200, 'sans', 12)).toEqual([''])
  })

  it('wraps at spaces when the box is narrow', () => {
    const lines = layoutText('one two three four five six', 60, 'sans', 12)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe('one two three four five six')
  })

  it('breaks a word that is wider than the box', () => {
    const lines = layoutText('Supercalifragilisticexpialidocious', 50, 'mono', 12)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('Supercalifragilisticexpialidocious')
  })

  it('uses the real metrics: a monospaced font fits the same number of letters per line', () => {
    // Courier is 0.6 em wide: 5 letters at 10 pt are 30 pt.
    expect(layoutText('abcdefgh', 30, 'mono', 10)).toEqual(['abcde', 'fgh'])
  })

  it('measures letters the fonts lack as a question mark', () => {
    expect(layoutText('漢字', 200, 'sans', 12)).toEqual(['漢字'])
  })
})

describe('textLayout', () => {
  it('spaces lines by the line height and puts the baseline inside the box', () => {
    const text = { text: 'a\nb', width: 100, font: 'sans' as const, size: 10 }
    expect(textLayout(text)).toMatchObject({ lineHeight: 10 * LINE_HEIGHT, height: 25 })
    expect(
      lineBaseline({ y: 100, size: 10 }, 1) - lineBaseline({ y: 100, size: 10 }, 0),
    ).toBeCloseTo(12.5)
  })
})

describe('pdfText', () => {
  it('keeps what WinAnsi has and replaces the rest', () => {
    const chars = new Set([...'abc é'].map((c) => c.codePointAt(0)!))
    expect(pdfText('abc é漢', chars)).toBe('abc é?')
  })
})
