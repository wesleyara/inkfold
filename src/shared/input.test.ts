import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INPUT_MAPPING,
  defaultPenSettings,
  INPUT_ACTIONS,
  INPUT_PRESETS,
  INPUT_SOURCES,
  inContact,
  isPress,
  presetOf,
  pressSource,
  resolvePress,
  sanitizeInputMapping,
  sanitizePenSettings,
  withButtonCount,
  withDefaultActions,
  withDetection,
  withEraserEnd,
  type PenSettings,
  type Tool,
} from './input'

const event = (pointerType: string, button: number, buttons: number) => ({
  pointerType,
  button,
  buttons,
})

const pen = defaultPenSettings()
const source = (pointerType: string, button: number, buttons: number, settings = pen) =>
  pressSource(event(pointerType, button, buttons), settings)

const press = (
  [pointerType, button, buttons]: [string, number, number],
  settings: Partial<PenSettings> = {},
  tool: Tool = 'pen',
) =>
  resolvePress(
    event(pointerType, button, buttons),
    { input: DEFAULT_INPUT_MAPPING, pen: { ...pen, ...settings } },
    tool,
  )

describe('pressSource', () => {
  it('tells the pen tip, each side button and the eraser end apart', () => {
    expect(source('pen', 0, 1)).toBe('tip')
    expect(source('pen', 2, 2)).toBe('side1')
    expect(source('pen', 1, 4)).toBe('side2')
    expect(source('pen', 5, 32)).toBe('eraser')
    // Side button held while the tip touches.
    expect(source('pen', 0, 3)).toBe('side1')
    // A second button pressed while the first is held.
    expect(source('pen', 1, 6)).toBe('side2')
  })

  it('follows the codes the pen was detected with', () => {
    const swapped = { ...pen, buttons: [1, 2] }
    expect(source('pen', 1, 4, swapped)).toBe('side1')
    expect(source('pen', 2, 2, swapped)).toBe('side2')
    expect(source('pen', 2, 2, withButtonCount(pen, 0))).toBe('unassigned')
  })

  it('keeps the middle mouse button for panning, unless the pen reports as a mouse', () => {
    expect(source('mouse', 1, 4)).toBeNull()
    expect(source('mouse', 2, 2)).toBe('side1')
    expect(source('mouse', 1, 4, { ...pen, asMouse: true })).toBe('side2')
  })

  it('reads hovering and fingers', () => {
    expect(source('mouse', -1, 0)).toBe('mouse')
    expect(source('pen', -1, 0)).toBe('tip')
    expect(source('touch', 0, 1)).toBe('touch')
  })
})

describe('resolvePress', () => {
  it('gives each side button its action and code', () => {
    expect(press(['pen', 2, 2])).toEqual({ action: 'pan', source: 'side1', code: 2 })
    expect(press(['pen', 1, 4], { side: ['pan', 'undo', 'none'] })).toEqual({
      action: 'undo',
      source: 'side2',
      code: 1,
    })
  })

  it('leaves the tip usable while a click or idle button is held', () => {
    expect(press(['pen', 0, 3], { side: ['undo', 'none', 'none'] })?.action).toBe('draw')
    expect(press(['pen', 0, 3], { side: ['none', 'none', 'none'] })?.action).toBe('draw')
    expect(press(['pen', 0, 3], { side: ['highlighter', 'none', 'none'] })?.action).toBe(
      'highlighter',
    )
  })

  it('turns drawing with the eraser tool into erasing', () => {
    expect(press(['pen', 0, 1], {}, 'eraser')?.action).toBe('erase')
    expect(press(['pen', 0, 1], {}, 'highlighter')?.action).toBe('draw')
  })

  it('pans with the hand tool, except for clicks, zoom and idle inputs', () => {
    expect(press(['pen', 5, 32], {}, 'hand')?.action).toBe('pan')
    expect(press(['pen', 2, 2], { side: ['zoom', 'none', 'none'] }, 'hand')?.action).toBe('zoom')
    expect(press(['pen', 2, 2], { side: ['redo', 'none', 'none'] }, 'hand')?.action).toBe('redo')
    expect(press(['pen', 2, 2], { side: ['none', 'none', 'none'] }, 'hand')?.action).toBe('none')
  })

  it('pans with buttons the profile does not list', () => {
    expect(press(['pen', 1, 4], { buttons: [2] })?.action).toBe('pan')
    expect(press(['mouse', 2, 2], { buttons: [] })?.action).toBe('pan')
  })
})

describe('contact and presses', () => {
  it('knows when a pen button is pressed in the air', () => {
    expect(inContact(event('pen', 2, 2))).toBe(false)
    expect(inContact(event('pen', 0, 3))).toBe(true)
    expect(inContact(event('pen', 5, 32))).toBe(true)
    expect(inContact(event('mouse', 2, 2))).toBe(true)
  })

  it('tells a press from a release or a move', () => {
    expect(isPress(event('pen', 1, 6))).toBe(true)
    expect(isPress(event('pen', 1, 2))).toBe(false)
    expect(isPress(event('pen', -1, 2))).toBe(false)
  })
})

describe('pen profile', () => {
  it('gives the second button the eraser when there is no eraser end', () => {
    expect(pen.side).toEqual(['pan', 'none', 'none'])
    expect(withEraserEnd(pen, false).side).toEqual(['pan', 'erase', 'none'])
    expect(withEraserEnd(withEraserEnd(pen, false), true).side).toEqual(['pan', 'none', 'none'])
    expect(withEraserEnd({ ...pen, side: ['pan', 'undo', 'none'] }, false).side[1]).toBe('undo')
    expect(defaultPenSettings('wacom').side[1]).toBe('erase')
  })

  it('adds and removes side buttons, keeping the codes', () => {
    const swapped = { ...pen, buttons: [1, 2] }
    expect(withButtonCount(swapped, 3).buttons).toEqual([1, 2, 3])
    expect(withButtonCount(swapped, 1).buttons).toEqual([1])
    expect(withButtonCount(swapped, 9).buttons).toHaveLength(3)
  })

  it('restores the actions without forgetting what the pen has', () => {
    const detected = { ...pen, buttons: [1, 2], hasEraser: false, asMouse: true }
    expect(withDefaultActions({ ...detected, side: ['undo', 'zoom', 'redo'] })).toEqual({
      ...detected,
      side: ['pan', 'erase', 'none'],
    })
  })

  it('takes what was detected', () => {
    const found = withDetection(pen, { buttons: [1, 2], hasEraser: false, asMouse: true })
    expect(found).toMatchObject({ buttons: [1, 2], hasEraser: false, asMouse: true })
    expect(found.side).toEqual(['pan', 'erase', 'none'])
  })

  it('moves the pen entries of an older mapping', () => {
    const moved = sanitizePenSettings(undefined, {
      pen: 'pan',
      penButton: 'draw',
      penEraser: 'none',
    })
    expect(moved).toMatchObject({ tip: 'pan', side: ['pen', 'none', 'none'], eraser: 'none' })
    expect(sanitizePenSettings(undefined, undefined)).toEqual(pen)
  })

  it('drops what is not valid', () => {
    expect(
      sanitizePenSettings({ brand: 'x', buttons: [1, 1, 9, '2'], side: ['zoom', 'draw'] }),
    ).toEqual({ ...pen, buttons: [1], side: ['zoom', 'none', 'none'] })
  })
})

describe('mouse and touch', () => {
  it('recognizes presets and customized mappings', () => {
    expect(presetOf(DEFAULT_INPUT_MAPPING)).toBe('mouseDraws')
    expect(presetOf(INPUT_PRESETS.mouseNavigates)).toBe('mouseNavigates')
    expect(presetOf({ ...DEFAULT_INPUT_MAPPING, touch: 'draw' })).toBeNull()
  })

  it('offers each source its default', () => {
    for (const name of INPUT_SOURCES)
      expect(INPUT_ACTIONS[name]).toContain(DEFAULT_INPUT_MAPPING[name])
  })

  it('drops actions a source does not allow', () => {
    expect(sanitizeInputMapping({ mouse: 'pan', touch: 7, penButton: 'pan' })).toEqual({
      mouse: 'pan',
      touch: 'pan',
    })
    expect(sanitizeInputMapping(undefined)).toEqual(DEFAULT_INPUT_MAPPING)
  })
})
