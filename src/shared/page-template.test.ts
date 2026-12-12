import { describe, expect, it } from 'vitest'
import {
  buildPattern,
  clampSpacing,
  normalizeBackground,
  PAGE_PRESETS,
  PAGE_TEMPLATES,
  patternColor,
  POINTS_PER_MM,
  templateUsesSpacing,
} from './page-template'

const A4 = [...PAGE_PRESETS.a4] as [number, number]
const LETTER = [...PAGE_PRESETS.letter] as [number, number]

describe('buildPattern', () => {
  it('draws nothing on a plain page, and treats unknown templates as plain', () => {
    expect(buildPattern('plain', A4)).toEqual({ lines: [], dots: [] })
    expect(buildPattern('hexagons', A4)).toEqual({ lines: [], dots: [] })
  })

  it('draws evenly spaced horizontal lines on a lined page', () => {
    const { lines, dots } = buildPattern('lined', A4, 20)
    expect(dots).toEqual([])
    expect(lines.length).toBeGreaterThan(30)
    expect(lines.every((l) => l.y1 === l.y2 && l.x1 === 0 && l.x2 === A4[0])).toBe(true)
    expect(lines[0]!.y1).toBe(40)
    expect(lines[1]!.y1 - lines[0]!.y1).toBe(20)
    expect(lines.at(-1)!.y1).toBeLessThanOrEqual(A4[1] - 20)
  })

  it('draws both directions on a grid, with equal margins on both sides', () => {
    const { lines } = buildPattern('grid', A4, 20)
    const rows = lines.filter((l) => l.y1 === l.y2)
    const cols = lines.filter((l) => l.x1 === l.x2)
    expect(rows.length).toBeGreaterThan(30)
    expect(cols.length).toBeGreaterThan(20)
    const firstX = cols[0]!.x1
    const lastX = cols.at(-1)!.x1
    expect(firstX).toBeCloseTo(A4[0] - lastX, 6)
  })

  it('puts a dot on every grid crossing of a dotted page, all inside the page', () => {
    const { lines, dots } = buildPattern('dotted', A4, 20)
    expect(lines).toEqual([])
    const grid = buildPattern('grid', A4, 20).lines
    const rows = grid.filter((l) => l.y1 === l.y2).length
    const cols = grid.filter((l) => l.x1 === l.x2).length
    expect(dots).toHaveLength(rows * cols)
    for (const d of dots) {
      expect(d.x - d.radius).toBeGreaterThanOrEqual(0)
      expect(d.x + d.radius).toBeLessThanOrEqual(A4[0])
      expect(d.y - d.radius).toBeGreaterThanOrEqual(0)
      expect(d.y + d.radius).toBeLessThanOrEqual(A4[1])
    }
  })

  it('draws millimeter paper with a stronger line every 5 and 10 mm', () => {
    const { lines } = buildPattern('millimeter', A4)
    const rows = lines.filter((l) => l.y1 === l.y2)
    const widths = new Set(rows.map((l) => l.width))
    expect(widths.size).toBe(3)
    const major = rows.filter((l) => l.width === 0.7)
    expect(major[1]!.y1 - major[0]!.y1).toBeCloseTo(POINTS_PER_MM * 10, 6)
    // about one line per millimeter of the page height (297 mm), centered in whole centimeters
    expect(rows.length).toBeGreaterThanOrEqual(290)
    expect(rows.length).toBeLessThanOrEqual(298)
  })

  it('ignores the spacing on plain and millimeter pages only', () => {
    expect(templateUsesSpacing('lined')).toBe(true)
    expect(templateUsesSpacing('grid')).toBe(true)
    expect(templateUsesSpacing('dotted')).toBe(true)
    expect(templateUsesSpacing('plain')).toBe(false)
    expect(templateUsesSpacing('millimeter')).toBe(false)
    expect(buildPattern('millimeter', A4, 10)).toEqual(buildPattern('millimeter', A4, 40))
  })

  it('changes the number of marks with the spacing', () => {
    const tight = buildPattern('grid', A4, 10).lines.length
    const wide = buildPattern('grid', A4, 40).lines.length
    expect(tight).toBeGreaterThan(wide * 2)
  })

  it.each(PAGE_TEMPLATES.filter((t) => t !== 'plain'))(
    '%s stays inside the page for different sizes',
    (template) => {
      for (const size of [A4, LETTER, [300, 200], [200, 300], [1000, 77.5]] as [number, number][]) {
        const { lines, dots } = buildPattern(template, size, 17)
        expect(lines.length + dots.length).toBeGreaterThan(0)
        for (const l of lines) {
          for (const [x, y] of [
            [l.x1, l.y1],
            [l.x2, l.y2],
          ] as const) {
            expect(x).toBeGreaterThanOrEqual(0)
            expect(x).toBeLessThanOrEqual(size[0])
            expect(y).toBeGreaterThanOrEqual(0)
            expect(y).toBeLessThanOrEqual(size[1])
          }
          expect(l.strength).toBeGreaterThan(0)
          expect(l.strength).toBeLessThanOrEqual(1)
        }
      }
    },
  )

  it('scales the mark count with the page size', () => {
    const small = buildPattern('grid', [200, 200], 20).lines.length
    const large = buildPattern('grid', [400, 400], 20).lines.length
    expect(large).toBeGreaterThan(small * 1.5)
  })

  it('keeps the spacing inside its limits', () => {
    expect(clampSpacing(1)).toBe(10)
    expect(clampSpacing(500)).toBe(40)
    expect(clampSpacing(Number.NaN)).toBe(20)
  })
})

describe('colors', () => {
  it('mixes the ink into the paper by strength', () => {
    expect(patternColor('#ffffff', 0)).toBe('#ffffff')
    expect(patternColor('#ffffff', 1)).toBe('#3b5b8c')
    expect(patternColor('#000000', 1)).toBe('#c8d3e6')
  })

  it('normalizes the background', () => {
    expect(normalizeBackground('#FFF8E1')).toBe('#fff8e1')
    expect(normalizeBackground('#abc')).toBe('#aabbcc')
    expect(normalizeBackground('red')).toBe('#ffffff')
    expect(normalizeBackground(undefined)).toBe('#ffffff')
  })
})
