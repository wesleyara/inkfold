import { describe, expect, it } from 'vitest'
import { contrastRatio, parseHex, readableOn } from './color'

describe('parseHex', () => {
  it('parses 6 and 3 digit colors, with or without #', () => {
    expect(parseHex('#2c55c9')).toEqual([44, 85, 201])
    expect(parseHex('fff')).toEqual([255, 255, 255])
    expect(parseHex('#ABC')).toEqual([170, 187, 204])
  })

  it('rejects invalid input', () => {
    expect(() => parseHex('#12')).toThrow()
    expect(() => parseHex('red')).toThrow()
  })
})

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })

  it('is symmetric', () => {
    expect(contrastRatio('#2c55c9', '#f4f5f7')).toBeCloseTo(contrastRatio('#f4f5f7', '#2c55c9'))
  })
})

describe('readableOn', () => {
  it('picks dark text on light colors and light text on dark colors', () => {
    expect(readableOn('#ffe066')).toBe('#10141c')
    expect(readableOn('#ffffff')).toBe('#10141c')
    expect(readableOn('#1d2330')).toBe('#ffffff')
    expect(readableOn('#2c55c9')).toBe('#ffffff')
  })
})
