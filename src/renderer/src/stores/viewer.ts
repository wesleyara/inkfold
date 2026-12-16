/**
 * How pages are shown: view mode, zoom and the thumbnail panel. These are preferences of the app
 * (not of a notebook), kept in localStorage so they survive restarts without dirtying the file.
 */

import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import type { TextRect } from '@shared/text-search'
import { clampZoom } from '@/lib/viewer-layout'

/** `continuous`: all pages in one vertical scroll. `single`: one page at a time. */
export type ViewMode = 'continuous' | 'single'

/** `fit-width` and `fit-page` follow the window size; `custom` keeps `zoom`. */
export type ZoomMode = 'fit-width' | 'fit-page' | 'custom'

/** What the column left of the pages shows. */
export type SidePanelTab = 'pages' | 'outline'

export interface ViewerPreferences {
  mode: ViewMode
  zoomMode: ZoomMode
  /** Zoom used in `custom` mode; 1 is 100%. */
  zoom: number
  thumbnailsOpen: boolean
  layersOpen: boolean
  sidePanelTab: SidePanelTab
}

export const VIEWER_STORAGE_KEY = 'inkfold.viewer'

export const DEFAULT_VIEWER_PREFERENCES: ViewerPreferences = {
  mode: 'continuous',
  zoomMode: 'fit-width',
  zoom: 1,
  thumbnailsOpen: true,
  layersOpen: false,
  sidePanelTab: 'pages',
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
    sidePanelTab: o['sidePanelTab'] === 'outline' ? 'outline' : d.sidePanelTab,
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
  const sidePanelTab = ref<SidePanelTab>(saved.sidePanelTab)
  /** Outline entries opened or closed by hand, for this session. */
  const outlineToggled = ref(new Set<string>())
  /** Bumped to scroll to the current page even when it did not change. */
  const scrollRequest = ref(0)

  /** Part of a page to bring into view, in the page's points (before the user's rotation). */
  const revealRequest = shallowRef<{ pageIndex: number; rect: TextRect } | null>(null)

  watch([mode, zoomMode, zoom, thumbnailsOpen, layersOpen, sidePanelTab], () => {
    const prefs: ViewerPreferences = {
      mode: mode.value,
      zoomMode: zoomMode.value,
      zoom: zoom.value,
      thumbnailsOpen: thumbnailsOpen.value,
      layersOpen: layersOpen.value,
      sidePanelTab: sidePanelTab.value,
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

  function toggleOutline(key: string): void {
    if (!outlineToggled.value.delete(key)) outlineToggled.value.add(key)
  }

  function requestScroll(): void {
    scrollRequest.value += 1
  }

  function reveal(pageIndex: number, rect: TextRect): void {
    revealRequest.value = { pageIndex, rect }
  }

  return {
    revealRequest,
    reveal,
    mode,
    zoomMode,
    zoom,
    thumbnailsOpen,
    layersOpen,
    sidePanelTab,
    outlineToggled,
    scrollRequest,
    setZoom,
    toggleOutline,
    requestScroll,
  }
})
