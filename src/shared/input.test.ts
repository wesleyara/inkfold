import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INPUT_MAPPING,
  INPUT_ACTIONS,
  INPUT_PRESETS,
  INPUT_SOURCES,
  inputSource,
  presetOf,
  resolveAction,
  sanitizeInputMapping,
} from './input'

const press = (pointerType: string, button: number, buttons: number) =>
  inputSource({ pointerType, button, buttons })

describe('inputSource', () => {
  it('tells the pen tip, side button and eraser apart', () => {
    expect(press('pen', 0, 1)).toBe('pen')
    expect(press('pen', 2, 2)).toBe('penButton')
    // Side button held while the tip touches.
    expect(press('pen', 0, 3)).toBe('penButton')
    expect(press('pen', 5, 32)).toBe('penEraser')
  })

  it('treats the right mouse button like the side button', () => {
    expect(press('mouse', 0, 1)).toBe('mouse')
    expect(press('mouse', 2, 2)).toBe('penButton')
  })

  it('leaves the middle button alone and reads hovering', () => {
    expect(press('mouse', 1, 4)).toBeNull()
    expect(press('mouse', -1, 0)).toBe('mouse')
    expect(press('pen', -1, 0)).toBe('pen')
    expect(press('touch', 0, 1)).toBe('touch')
  })
})

describe('resolveAction', () => {
  it('turns drawing with the eraser tool into erasing', () => {
    expect(resolveAction('pen', DEFAULT_INPUT_MAPPING, 'eraser')).toBe('erase')
    expect(resolveAction('pen', DEFAULT_INPUT_MAPPING, 'highlighter')).toBe('draw')
  })

  it('pans with the hand tool, except inputs set to do nothing', () => {
    const mapping = { ...DEFAULT_INPUT_MAPPING, touch: 'none' as const }
    expect(resolveAction('penEraser', mapping, 'hand')).toBe('pan')
    expect(resolveAction('touch', mapping, 'hand')).toBe('none')
  })
})

describe('presets and sanitizing', () => {
  it('recognizes presets and customized mappings', () => {
    expect(presetOf(DEFAULT_INPUT_MAPPING)).toBe('mouseDraws')
    expect(presetOf(INPUT_PRESETS.mouseNavigates)).toBe('mouseNavigates')
    expect(presetOf({ ...DEFAULT_INPUT_MAPPING, touch: 'draw' })).toBeNull()
  })

  it('offers each source its default', () => {
    for (const source of INPUT_SOURCES)
      expect(INPUT_ACTIONS[source]).toContain(DEFAULT_INPUT_MAPPING[source])
  })

  it('drops actions a source does not allow', () => {
    expect(sanitizeInputMapping({ pen: 'none', mouse: 'pan', touch: 7 })).toEqual({
      ...DEFAULT_INPUT_MAPPING,
      mouse: 'pan',
    })
    expect(sanitizeInputMapping(undefined)).toEqual(DEFAULT_INPUT_MAPPING)
  })
})
