import { describe, expect, it } from 'vitest'

import { extractFormulas, isOnlyFormulas, texToVector } from './math-svg'

describe('texToVector', () => {
  it('turns a formula into outlines inside its box', async () => {
    const math = await texToVector('\\int_0^1 \\frac{x^2}{\\sqrt{1+x}}\\,dx')
    expect(math.width).toBeGreaterThan(0)
    expect(math.height).toBeGreaterThan(0)
    // Integral, 2 digits, x, fraction bar, square root, 1, +, x, d, x: well over 10 outlines.
    expect(math.paths.length).toBeGreaterThan(10)
    const numbers = math.paths
      .join(' ')
      .match(/-?\d+(\.\d+)?/g)!
      .map(Number)
    // Flattened into a top-left origin space: nothing falls far outside the box.
    expect(Math.min(...numbers)).toBeGreaterThan(-math.width * 0.1)
    expect(Math.max(...numbers)).toBeLessThan(Math.max(math.width, math.height) * 1.1)
    expect(math.baseline).toBeGreaterThan(0)
    expect(math.baseline).toBeLessThan(math.height)
  }, 30000)

  it('rejects invalid LaTeX', async () => {
    await expect(texToVector('\\frac{1')).rejects.toThrow()
  })
})

describe('extractFormulas', () => {
  it('finds display and inline formulas but skips code', () => {
    const found = extractFormulas('a $x^2$ b\n\n$$\\sum_i i$$\n\n`$no$`\n```\n$$no$$\n```')
    expect(found).toEqual([
      { tex: 'x^2', display: false },
      { tex: '\\sum_i i', display: true },
    ])
  })
})

describe('isOnlyFormulas', () => {
  it('is true only when drawing the formulas draws everything', () => {
    expect(isOnlyFormulas('$$a$$\n\n$b$')).toBe(true)
    expect(isOnlyFormulas('Let $$a$$ be')).toBe(false)
    expect(isOnlyFormulas('# Title\n$a$')).toBe(false)
    expect(isOnlyFormulas('plain')).toBe(false)
  })
})

describe('characters outside the TeX fonts', () => {
  it('are refused, so the export falls back to the picture instead of dropping them', async () => {
    await expect(texToVector('\\text{日本語}')).rejects.toThrow()
  })
})
