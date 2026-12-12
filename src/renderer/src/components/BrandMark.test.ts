import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import BrandMark from './BrandMark.vue'

describe('BrandMark', () => {
  it('is decorative by default', () => {
    const svg = mount(BrandMark).find('svg')
    expect(svg.attributes('aria-hidden')).toBe('true')
    expect(svg.attributes('role')).toBeUndefined()
    expect(svg.attributes('width')).toBe('20')
  })

  it('exposes an accessible name when labelled', () => {
    const svg = mount(BrandMark, { props: { label: 'Inkfold', size: 32 } }).find('svg')
    expect(svg.attributes('role')).toBe('img')
    expect(svg.attributes('aria-label')).toBe('Inkfold')
    expect(svg.attributes('aria-hidden')).toBeUndefined()
    expect(svg.attributes('height')).toBe('32')
  })
})
