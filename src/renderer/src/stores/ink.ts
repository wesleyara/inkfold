/**
 * The drawing tools: which one is active and how each is set up. Preferences of the app (not of a
 * notebook), kept in localStorage so picking a color does not dirty the file.
 */

import { defineStore } from 'pinia'
import { reactive, ref, watch } from 'vue'
import type { EraserMode, InkTool } from '@shared/ink'
import type { Tool } from '@shared/input'
import { SHAPE_KINDS, TEXT_FONTS, type ShapeKind, type TextFont } from '@shared/notebook'
import { TEXT_SIZES } from '@shared/text'

/** `hand` drags the page around instead of drawing. */
export type { Tool }

/** The lasso follows the pen (`free`) or drags out a rectangle (`rect`). */
export type LassoMode = 'free' | 'rect'

export interface InkSettings {
  color: string
  /** In page points. */
  width: number
}

/** How shapes are drawn: color and line width, in page points. */
export interface ShapeSettings {
  color: string
  width: number
}

/** How new text boxes look. */
export interface TextSettings {
  font: TextFont
  /** In page points. */
  size: number
  color: string
}

export const SHAPE_WIDTHS: WidthRange = {
  min: 0.4,
  max: 12,
  step: 0.1,
  presets: [
    { id: 'fine', width: 1.2 },
    { id: 'medium', width: 2.4 },
    { id: 'bold', width: 5 },
  ],
}

export const TEXT_SIZE_PRESETS = [10, 12, 14, 18, 24, 36] as const

export const INK_COLORS: Record<InkTool, readonly { id: string; color: string }[]> = {
  pen: [
    { id: 'graphite', color: '#1d2330' },
    { id: 'cobalt', color: '#2c55c9' },
    { id: 'vermilion', color: '#c0392b' },
    { id: 'green', color: '#1f7a3a' },
    { id: 'violet', color: '#7a3fb0' },
    { id: 'white', color: '#ffffff' },
  ],
  highlighter: [
    { id: 'yellow', color: '#ffe066' },
    { id: 'green', color: '#a3e3a0' },
    { id: 'blue', color: '#9cd3ff' },
    { id: 'pink', color: '#ffb3c7' },
    { id: 'orange', color: '#ffc58a' },
  ],
}

export interface WidthRange {
  min: number
  max: number
  step: number
  presets: { id: 'fine' | 'medium' | 'bold'; width: number }[]
}

const presets = (fine: number, medium: number, bold: number): WidthRange['presets'] => [
  { id: 'fine', width: fine },
  { id: 'medium', width: medium },
  { id: 'bold', width: bold },
]

export const WIDTHS: Record<InkTool | 'eraser', WidthRange> = {
  pen: { min: 0.4, max: 12, step: 0.1, presets: presets(1.2, 2.4, 5) },
  highlighter: { min: 4, max: 32, step: 1, presets: presets(8, 14, 22) },
  eraser: { min: 4, max: 60, step: 1, presets: presets(8, 16, 32) },
}

export interface InkPreferences {
  tool: Tool
  pen: InkSettings
  highlighter: InkSettings
  eraserMode: EraserMode
  /** Eraser diameter in page points. */
  eraserSize: number
  lassoMode: LassoMode
  shape: ShapeKind
  shapeStyle: ShapeSettings
  textStyle: TextSettings
  /** Whether the pen's pressure changes the line width. */
  pressure: boolean
}

export const INK_STORAGE_KEY = 'inkfold.ink'

export const DEFAULT_INK_PREFERENCES: InkPreferences = {
  tool: 'pen',
  pen: { color: '#2c55c9', width: 2.4 },
  highlighter: { color: '#ffe066', width: 14 },
  eraserMode: 'area',
  eraserSize: 16,
  lassoMode: 'free',
  shape: 'line',
  shapeStyle: { color: '#1d2330', width: 2.4 },
  textStyle: { font: 'sans', size: 14, color: '#1d2330' },
  pressure: true,
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Reads saved preferences leniently: anything missing or invalid falls back to the default. */
export function parseInkPreferences(raw: unknown): InkPreferences {
  const o = isObject(raw) ? raw : {}
  const d = DEFAULT_INK_PREFERENCES
  const width = (value: unknown, range: WidthRange, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(Math.max(value, range.min), range.max)
      : fallback
  const color = (value: unknown, fallback: string): string =>
    typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback
  const textStyle = isObject(o['textStyle']) ? o['textStyle'] : {}
  const settings = (value: unknown, tool: InkTool): InkSettings => {
    const s = isObject(value) ? value : {}
    return {
      color:
        typeof s['color'] === 'string' && /^#[0-9a-f]{6}$/i.test(s['color'])
          ? s['color'].toLowerCase()
          : d[tool].color,
      width: width(s['width'], WIDTHS[tool], d[tool].width),
    }
  }
  const tool = o['tool']
  return {
    tool:
      tool === 'pen' ||
      tool === 'highlighter' ||
      tool === 'eraser' ||
      tool === 'lasso' ||
      tool === 'shape' ||
      tool === 'text' ||
      tool === 'crop' ||
      tool === 'block' ||
      tool === 'move' ||
      tool === 'hand'
        ? tool
        : d.tool,
    pen: settings(o['pen'], 'pen'),
    highlighter: settings(o['highlighter'], 'highlighter'),
    eraserMode:
      o['eraserMode'] === 'area' || o['eraserMode'] === 'stroke' ? o['eraserMode'] : d.eraserMode,
    eraserSize: width(o['eraserSize'], WIDTHS.eraser, d.eraserSize),
    lassoMode:
      o['lassoMode'] === 'rect' || o['lassoMode'] === 'free' ? o['lassoMode'] : d.lassoMode,
    shape: SHAPE_KINDS.includes(o['shape'] as ShapeKind) ? (o['shape'] as ShapeKind) : d.shape,
    shapeStyle: {
      color: color(isObject(o['shapeStyle']) ? o['shapeStyle']['color'] : null, d.shapeStyle.color),
      width: width(
        isObject(o['shapeStyle']) ? o['shapeStyle']['width'] : null,
        SHAPE_WIDTHS,
        d.shapeStyle.width,
      ),
    },
    textStyle: {
      font: TEXT_FONTS.includes(textStyle['font'] as TextFont)
        ? (textStyle['font'] as TextFont)
        : d.textStyle.font,
      size: width(textStyle['size'], { ...SHAPE_WIDTHS, ...TEXT_SIZES, step: 1 }, d.textStyle.size),
      color: color(textStyle['color'], d.textStyle.color),
    },
    pressure: typeof o['pressure'] === 'boolean' ? o['pressure'] : d.pressure,
  }
}

function readSaved(): InkPreferences {
  try {
    return parseInkPreferences(JSON.parse(localStorage.getItem(INK_STORAGE_KEY) ?? 'null'))
  } catch {
    return parseInkPreferences(null)
  }
}

export const useInkStore = defineStore('ink', () => {
  const saved = readSaved()
  const tool = ref<Tool>(saved.tool)
  const pen = reactive(saved.pen)
  const highlighter = reactive(saved.highlighter)
  const eraserMode = ref<EraserMode>(saved.eraserMode)
  const eraserSize = ref(saved.eraserSize)
  const pressure = ref(saved.pressure)
  const lassoMode = ref<LassoMode>(saved.lassoMode)
  const shape = ref<ShapeKind>(saved.shape)
  const shapeStyle = reactive(saved.shapeStyle)
  const textStyle = reactive(saved.textStyle)

  watch(
    [
      tool,
      pen,
      highlighter,
      eraserMode,
      eraserSize,
      pressure,
      lassoMode,
      shape,
      shapeStyle,
      textStyle,
    ],
    () => {
      const prefs: InkPreferences = {
        tool: tool.value,
        pen: { ...pen },
        highlighter: { ...highlighter },
        eraserMode: eraserMode.value,
        eraserSize: eraserSize.value,
        pressure: pressure.value,
        lassoMode: lassoMode.value,
        shape: shape.value,
        shapeStyle: { ...shapeStyle },
        textStyle: { ...textStyle },
      }
      try {
        localStorage.setItem(INK_STORAGE_KEY, JSON.stringify(prefs))
      } catch {
        // Storage full or unavailable: the preference just does not survive a restart.
      }
    },
  )

  /** The last tool that draws, to go back to from the eraser. */
  let lastInkTool: InkTool = 'pen'
  watch(
    tool,
    (value) => {
      if (value === 'pen' || value === 'highlighter') lastInkTool = value
    },
    { immediate: true, flush: 'sync' },
  )

  /** Picks up the eraser, or goes back to the tool used before it. */
  function toggleEraser(): void {
    tool.value = tool.value === 'eraser' ? lastInkTool : 'eraser'
  }

  /** Switches to the other eraser type, picking up the eraser. */
  function toggleEraserMode(): void {
    eraserMode.value = eraserMode.value === 'area' ? 'stroke' : 'area'
    tool.value = 'eraser'
  }

  /** Switches to the other lasso shape, picking up the lasso. */
  function toggleLassoMode(): void {
    lassoMode.value = lassoMode.value === 'free' ? 'rect' : 'free'
    tool.value = 'lasso'
  }

  return {
    tool,
    pen,
    highlighter,
    eraserMode,
    eraserSize,
    pressure,
    lassoMode,
    shape,
    shapeStyle,
    textStyle,
    toggleLassoMode,
    toggleEraser,
    toggleEraserMode,
  }
})
