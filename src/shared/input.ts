/**
 * What each way of touching a page does. Pure: the drawing surface and the viewer both ask here,
 * so they always agree on who takes a press.
 */

/** `pen` is the tip; `penButton` is also the right mouse button, which some drivers send. */
export const INPUT_SOURCES = ['pen', 'penButton', 'penEraser', 'mouse', 'touch'] as const
export type InputSource = (typeof INPUT_SOURCES)[number]

/** `draw` uses the active tool; `none` ignores the press. */
export type InputAction = 'draw' | 'erase' | 'pan' | 'none'

export const INPUT_ACTIONS: Record<InputSource, readonly InputAction[]> = {
  pen: ['draw', 'erase', 'pan'],
  penButton: ['pan', 'erase', 'draw', 'none'],
  penEraser: ['erase', 'draw', 'pan', 'none'],
  mouse: ['draw', 'erase', 'pan'],
  touch: ['pan', 'draw', 'erase', 'none'],
}

export type InputMapping = Record<InputSource, InputAction>

export const DEFAULT_INPUT_MAPPING: InputMapping = {
  pen: 'draw',
  penButton: 'pan',
  penEraser: 'erase',
  mouse: 'draw',
  touch: 'pan',
}

export const INPUT_PRESETS = {
  mouseDraws: DEFAULT_INPUT_MAPPING,
  mouseNavigates: { ...DEFAULT_INPUT_MAPPING, mouse: 'pan' },
} as const satisfies Record<string, InputMapping>

export type InputPreset = keyof typeof INPUT_PRESETS

/** The preset a mapping is exactly, or `null` when it was customized. */
export function presetOf(mapping: InputMapping): InputPreset | null {
  const names = Object.keys(INPUT_PRESETS) as InputPreset[]
  return (
    names.find((name) => INPUT_SOURCES.every((s) => INPUT_PRESETS[name][s] === mapping[s])) ?? null
  )
}

/** Keeps only actions the source allows; anything else falls back to the default. */
export function sanitizeInputMapping(raw: unknown): InputMapping {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const mapping = { ...DEFAULT_INPUT_MAPPING }
  for (const source of INPUT_SOURCES) {
    const action = value[source] as InputAction
    if (INPUT_ACTIONS[source].includes(action)) mapping[source] = action
  }
  return mapping
}

/** The fields of a `PointerEvent` that tell what is pressing. */
export interface PointerInput {
  pointerType: string
  /** The button that changed: -1 on moves, 0 main, 1 middle, 2 side, 5 pen eraser. */
  button: number
  /** Buttons held: bit 2 is the side button, bit 32 the pen eraser. */
  buttons: number
}

/**
 * Which input a press (or hover) is. `null` for the middle button and others, which are not
 * configurable: the middle button always pans.
 */
export function inputSource({ pointerType, button, buttons }: PointerInput): InputSource | null {
  if (pointerType === 'touch') return 'touch'
  if (pointerType === 'pen' && (button === 5 || (buttons & 32) !== 0)) return 'penEraser'
  if (button === 2 || (buttons & 2) !== 0) return 'penButton'
  if (button === 0 || (button === -1 && (buttons & ~1) === 0))
    return pointerType === 'pen' ? 'pen' : 'mouse'
  return null
}

/** The hand tool turns every input that does something into panning. */
export function resolveAction(
  source: InputSource,
  mapping: InputMapping,
  tool: 'pen' | 'highlighter' | 'eraser' | 'hand',
): InputAction {
  const action = mapping[source]
  if (action === 'none') return 'none'
  if (tool === 'hand') return 'pan'
  return action === 'draw' && tool === 'eraser' ? 'erase' : action
}
