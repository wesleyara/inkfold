import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { MAX_ZOOM } from '@/lib/viewer-layout'
import {
  DEFAULT_VIEWER_PREFERENCES,
  parseViewerPreferences,
  useViewerStore,
  VIEWER_STORAGE_KEY,
} from './viewer'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('parseViewerPreferences', () => {
  it('falls back to the defaults for missing or invalid values', () => {
    expect(parseViewerPreferences(null)).toEqual(DEFAULT_VIEWER_PREFERENCES)
    expect(
      parseViewerPreferences({ mode: 'spread', zoomMode: 'x', zoom: 'big', thumbnailsOpen: 1 }),
    ).toEqual(DEFAULT_VIEWER_PREFERENCES)
  })

  it('keeps valid values and clamps the zoom', () => {
    expect(
      parseViewerPreferences({
        mode: 'single',
        zoomMode: 'custom',
        zoom: 99,
        thumbnailsOpen: false,
        layersOpen: true,
        sidePanelTab: 'outline',
      }),
    ).toEqual({
      mode: 'single',
      zoomMode: 'custom',
      zoom: MAX_ZOOM,
      thumbnailsOpen: false,
      layersOpen: true,
      sidePanelTab: 'outline',
    })
  })
})

describe('viewer store', () => {
  it('starts from the defaults', () => {
    const viewer = useViewerStore()
    expect(viewer.mode).toBe('continuous')
    expect(viewer.zoomMode).toBe('fit-width')
    expect(viewer.thumbnailsOpen).toBe(true)
  })

  it('a fixed zoom leaves the fit modes', () => {
    const viewer = useViewerStore()
    viewer.setZoom(1.5)
    expect(viewer.zoom).toBe(1.5)
    expect(viewer.zoomMode).toBe('custom')
  })

  it('remembers the preferences across restarts', async () => {
    const viewer = useViewerStore()
    viewer.mode = 'single'
    viewer.thumbnailsOpen = false
    viewer.setZoom(2)
    await nextTick()
    expect(JSON.parse(localStorage.getItem(VIEWER_STORAGE_KEY)!)).toMatchObject({
      mode: 'single',
      zoom: 2,
    })

    setActivePinia(createPinia())
    const again = useViewerStore()
    expect(again.mode).toBe('single')
    expect(again.thumbnailsOpen).toBe(false)
    expect(again.zoomMode).toBe('custom')
    expect(again.zoom).toBe(2)
  })

  it('ignores unreadable saved data', () => {
    localStorage.setItem(VIEWER_STORAGE_KEY, '{not json')
    expect(useViewerStore().mode).toBe('continuous')
  })
})
