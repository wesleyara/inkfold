import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { DEFAULT_INK_PREFERENCES, INK_STORAGE_KEY, parseInkPreferences, useInkStore } from './ink'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('parseInkPreferences', () => {
  it('falls back to the defaults for missing or invalid values', () => {
    expect(parseInkPreferences(null)).toEqual(DEFAULT_INK_PREFERENCES)
    expect(
      parseInkPreferences({ tool: 'brush', pen: { color: 'red', width: 'big' }, pressure: 1 }),
    ).toEqual(DEFAULT_INK_PREFERENCES)
  })

  it('keeps valid values, with widths inside their range', () => {
    const parsed = parseInkPreferences({
      tool: 'eraser',
      pen: { color: '#AABBCC', width: 99 },
      eraserMode: 'area',
      eraserSize: 0,
      pressure: false,
    })
    expect(parsed).toMatchObject({
      tool: 'eraser',
      pen: { color: '#aabbcc', width: 12 },
      eraserMode: 'area',
      eraserSize: 4,
      pressure: false,
    })
  })
})

describe('ink store', () => {
  it('remembers the tool setup', async () => {
    const ink = useInkStore()
    ink.tool = 'highlighter'
    ink.highlighter.color = '#9cd3ff'
    await nextTick()
    expect(JSON.parse(localStorage.getItem(INK_STORAGE_KEY)!)).toMatchObject({
      tool: 'highlighter',
      highlighter: { color: '#9cd3ff', width: 14 },
    })
  })

  it('switches the eraser type, picking up the eraser', () => {
    const ink = useInkStore()
    expect(ink.eraserMode).toBe('area')
    ink.toggleEraserMode()
    expect([ink.tool, ink.eraserMode]).toEqual(['eraser', 'stroke'])
    ink.toggleEraserMode()
    expect(ink.eraserMode).toBe('area')
  })
})

describe('lasso', () => {
  it('is remembered with its shape', () => {
    expect(parseInkPreferences({ tool: 'lasso', lassoMode: 'rect' })).toMatchObject({
      tool: 'lasso',
      lassoMode: 'rect',
    })
    expect(parseInkPreferences({ lassoMode: 'star' }).lassoMode).toBe('free')
  })

  it('switches the shape, picking up the lasso', () => {
    const ink = useInkStore()
    ink.toggleLassoMode()
    expect([ink.tool, ink.lassoMode]).toEqual(['lasso', 'rect'])
    ink.toggleLassoMode()
    expect(ink.lassoMode).toBe('free')
  })
})

describe('toggleEraser', () => {
  it('goes to the eraser and back to the tool used before', () => {
    const ink = useInkStore()
    ink.tool = 'highlighter'
    ink.toggleEraser()
    expect(ink.tool).toBe('eraser')
    ink.toggleEraser()
    expect(ink.tool).toBe('highlighter')
  })
})
