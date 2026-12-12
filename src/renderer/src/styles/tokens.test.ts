import { describe, expect, it } from 'vitest'
import { contrastRatio } from '@/lib/color'
import css from './tokens.css?raw'

/** Extracts `--name: value;` declarations from the first block matching `selector`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`Missing block ${selector}`)
  const body = css.slice(start, css.indexOf('\n}', start))
  const vars: Record<string, string> = {}
  for (const match of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    vars[match[1]!] = match[2]!.trim()
  }
  return vars
}

const root = block(':root')
const themes = { light: root, dark: { ...root, ...block('.dark') } }

/** Resolves `var(--x)` chains down to a hex color. */
function resolve(vars: Record<string, string>, name: string): string {
  let value = vars[name]
  for (let i = 0; value?.startsWith('var(') && i < 10; i++) {
    value = vars[value.slice(4, -1).trim()]
  }
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`${name} does not resolve to a hex color (got ${value})`)
  }
  return value
}

const TEXT_ON_SURFACES = [
  '--color-text',
  '--color-text-muted',
  '--color-accent',
  '--color-success',
  '--color-warning',
  '--color-error',
]
const SURFACES = ['--color-bg', '--color-bg-elevated', '--color-bg-muted']

describe.each(Object.entries(themes))('%s theme', (_name, vars) => {
  it.each(TEXT_ON_SURFACES)('%s passes AA (4.5:1) on every surface', (fg) => {
    for (const bg of SURFACES) {
      const ratio = contrastRatio(resolve(vars, fg), resolve(vars, bg))
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('filled buttons pass AA', () => {
    expect(
      contrastRatio(resolve(vars, '--color-accent-fg'), resolve(vars, '--color-accent')),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(resolve(vars, '--color-accent-fg'), resolve(vars, '--color-accent-hover')),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(resolve(vars, '--color-error-fg'), resolve(vars, '--color-error')),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(resolve(vars, '--color-error-fg'), resolve(vars, '--color-error-hover')),
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('control borders and the focus ring reach 3:1 (non-text contrast)', () => {
    for (const bg of ['--color-bg', '--color-bg-elevated']) {
      expect(
        contrastRatio(resolve(vars, '--color-border-strong'), resolve(vars, bg)),
      ).toBeGreaterThanOrEqual(3)
      expect(
        contrastRatio(resolve(vars, '--color-focus'), resolve(vars, bg)),
      ).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('shape tokens', () => {
  it('uses a 6px radius', () => {
    expect(root['--radius']).toBe('6px')
  })
})
