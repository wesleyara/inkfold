/**
 * How pages are shown: view mode, zoom and the thumbnail panel. These are preferences of the app
 * (not of a notebook), kept in localStorage so they survive restarts without dirtying the file.
 */

import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { clampZoom } from '@/lib/viewer-layout'

/** `continuous`: all pages in one vertical scroll. `single`: one page at a time. */
export type ViewMode = 'continuous' | 'single'

/** `fit-width` and `fit-page` follow the window size; `custom` keeps `zoom`. */
export type ZoomMode = 'fit-width' | 'fit-page' | 'custom'

export interface ViewerPreferences {
  mode: ViewMode
  zoomMode: ZoomMode
  /** Zoom used in `custom` mode; 1 is 100%. */
  zoom: number
  thumbnailsOpen: boolean
  layersOpen: boolean
}

export const VIEWER_STORAGE_KEY = 'inkfold.viewer'

export const DEFAULT_VIEWER_PREFERENCES: ViewerPreferences = {
  mode: 'continuous',
  zoomMode: 'fit-width',
  zoom: 1,
  thumbnailsOpen: true,
  layersOpen: false,
}

/** Reads saved preferences leniently: anything missing or invalid falls back to the default. */
export function parseViewerPreferences(raw: unknown): ViewerPreferences {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const d = DEFAULT_VIEWER_PREFERENCES
  return {
    mode: o['mode'] === 'single' || o['mode'] === 'continuous' ? o['mode'] : d.mode,
    zoomMode:
      o['zoomMode'] === 'fit-width' || o['zoomMode'] === 'fit-page' || o['zoomMode'] === 'custom'
        ? o['zoomMode']
        : d.zoomMode,
    zoom: typeof o['zoom'] === 'number' ? clampZoom(o['zoom']) : d.zoom,
    thumbnailsOpen:
      typeof o['thumbnailsOpen'] === 'boolean' ? o['thumbnailsOpen'] : d.thumbnailsOpen,
    layersOpen: typeof o['layersOpen'] === 'boolean' ? o['layersOpen'] : d.layersOpen,
  }
}

function readSaved(): ViewerPreferences {
  try {
    return parseViewerPreferences(JSON.parse(localStorage.getItem(VIEWER_STORAGE_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_VIEWER_PREFERENCES }
  }
}

export const useViewerStore = defineStore('viewer', () => {
  const saved = readSaved()
  const mode = ref<ViewMode>(saved.mode)
  const zoomMode = ref<ZoomMode>(saved.zoomMode)
  const zoom = ref(saved.zoom)
  const thumbnailsOpen = ref(saved.thumbnailsOpen)
  const layersOpen = ref(saved.layersOpen)

  watch([mode, zoomMode, zoom, thumbnailsOpen, layersOpen], () => {
    const prefs: ViewerPreferences = {
      mode: mode.value,
      zoomMode: zoomMode.value,
      zoom: zoom.value,
      thumbnailsOpen: thumbnailsOpen.value,
      layersOpen: layersOpen.value,
    }
    try {
      localStorage.setItem(VIEWER_STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      // Storage full or unavailable: the preference just does not survive a restart.
    }
  })

  /** Sets a fixed zoom (clamped to the supported range). */
  function setZoom(value: number): void {
    zoom.value = clampZoom(value)
    zoomMode.value = 'custom'
  }

  return { mode, zoomMode, zoom, thumbnailsOpen, layersOpen, setZoom }
})
