/**
 * What each way of touching a page does. Pure: the drawing surface, the viewer and the pen
 * settings all ask here, so they always agree on who takes a press.
 *
 * The pen is described by a profile: which side buttons it has (as the `PointerEvent.button` code
 * each one arrives with, which varies by driver and system) and whether it has an eraser end.
 */

export type Tool =
  'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text' | 'crop' | 'block' | 'move' | 'hand'

// ---------------------------------------------------------------------------------------------
// Mouse and touch

export const INPUT_SOURCES = ['mouse', 'touch'] as const
export type InputSource = (typeof INPUT_SOURCES)[number]

/** `draw` uses the active tool; `none` ignores the press. */
export type InputAction = 'draw' | 'erase' | 'pan' | 'none'

export const INPUT_ACTIONS: Record<InputSource, readonly InputAction[]> = {
  mouse: ['draw', 'erase', 'pan'],
  touch: ['pan', 'draw', 'erase', 'none'],
}

export type InputMapping = Record<InputSource, InputAction>

export const DEFAULT_INPUT_MAPPING: InputMapping = { mouse: 'draw', touch: 'pan' }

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

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

/** Keeps only actions the source allows; anything else falls back to the default. */
export function sanitizeInputMapping(raw: unknown): InputMapping {
  const value = record(raw)
  return {
    mouse: oneOf(value['mouse'], INPUT_ACTIONS.mouse, DEFAULT_INPUT_MAPPING.mouse),
    touch: oneOf(value['touch'], INPUT_ACTIONS.touch, DEFAULT_INPUT_MAPPING.touch),
  }
}

// ---------------------------------------------------------------------------------------------
// The pen

/** `pen` and `highlighter` draw with that tool while held; the last three act once per click. */
export const PEN_ACTIONS = [
  'pan',
  'erase',
  'zoom',
  'pen',
  'highlighter',
  'toggleEraser',
  'undo',
  'redo',
  'none',
] as const
export type PenAction = (typeof PEN_ACTIONS)[number]

export const PEN_TIP_ACTIONS = ['draw', 'erase', 'pan'] as const
export type PenTipAction = (typeof PEN_TIP_ACTIONS)[number]

/** Starting points only: models of a brand differ, so everything stays adjustable. */
export const PEN_BRANDS = ['generic', 'wacom', 'xppen', 'huion'] as const
export type PenBrand = (typeof PEN_BRANDS)[number]

export const MAX_SIDE_BUTTONS = 3

/** Codes given to side buttons that were not detected, in order: right, middle, back, forward. */
export const BUTTON_CODES = [2, 1, 3, 4] as const

export interface PenSettings {
  brand: PenBrand
  /** `PointerEvent.button` code of each side button, button 1 first. At most three, all distinct. */
  buttons: number[]
  hasEraser: boolean
  /** The driver reports the pen as a mouse, so its buttons arrive as mouse buttons. */
  asMouse: boolean
  tip: PenTipAction
  /** Actions of side buttons 1 to 3, kept even for buttons the pen does not have. */
  side: [PenAction, PenAction, PenAction]
  eraser: PenAction
}

/** Without an eraser end, the second button takes its place. */
const secondButtonDefault = (hasEraser: boolean): PenAction => (hasEraser ? 'none' : 'erase')

/**
 * Only the Wacom entry comes from checked hardware (One by Wacom CTL-472); the others share the
 * generic guess until a pen of theirs is checked.
 */
const BRAND_PROFILES: Record<PenBrand, { count: number; hasEraser: boolean }> = {
  generic: { count: 2, hasEraser: true },
  wacom: { count: 2, hasEraser: false },
  xppen: { count: 2, hasEraser: true },
  huion: { count: 2, hasEraser: true },
}

export function defaultPenSettings(brand: PenBrand = 'generic'): PenSettings {
  const { count, hasEraser } = BRAND_PROFILES[brand]
  return {
    brand,
    buttons: BUTTON_CODES.slice(0, count),
    hasEraser,
    asMouse: false,
    tip: 'draw',
    side: ['pan', secondButtonDefault(hasEraser), 'none'],
    eraser: 'erase',
  }
}

/** Default actions for the same pen: what it has, detected or not, stays. */
export function withDefaultActions(pen: PenSettings): PenSettings {
  return {
    ...pen,
    tip: 'draw',
    side: ['pan', secondButtonDefault(pen.hasEraser), 'none'],
    eraser: 'erase',
  }
}

/** Adds or removes side buttons at the end, keeping the codes of the ones that stay. */
export function withButtonCount(pen: PenSettings, count: number): PenSettings {
  const wanted = Math.min(Math.max(Math.trunc(count), 0), MAX_SIDE_BUTTONS)
  const buttons = pen.buttons.slice(0, wanted)
  for (const code of BUTTON_CODES) {
    if (buttons.length >= wanted) break
    if (!buttons.includes(code)) buttons.push(code)
  }
  return { ...pen, buttons }
}

/** The second button follows the eraser end, unless it was customized. */
export function withEraserEnd(pen: PenSettings, hasEraser: boolean): PenSettings {
  const [first, second, third] = pen.side
  const untouched = second === secondButtonDefault(pen.hasEraser)
  return {
    ...pen,
    hasEraser,
    side: [first, untouched ? secondButtonDefault(hasEraser) : second, third],
  }
}

/** What "Detect my pen" found. */
export interface PenDetection {
  buttons: number[]
  hasEraser: boolean
  asMouse: boolean
}

export function withDetection(pen: PenSettings, found: PenDetection): PenSettings {
  return {
    ...withEraserEnd(pen, found.hasEraser),
    buttons: found.buttons.slice(0, MAX_SIDE_BUTTONS),
    asMouse: found.asMouse,
  }
}

/** Earlier versions kept the pen inside the input mapping, where `draw` meant the active tool. */
function legacyAction(value: unknown, fallback: PenAction): PenAction {
  return value === 'draw' ? 'pen' : oneOf(value, PEN_ACTIONS, fallback)
}

/** Reads saved settings leniently, moving over the pen entries of an older input mapping. */
export function sanitizePenSettings(raw: unknown, legacyInput?: unknown): PenSettings {
  if (typeof raw !== 'object' || raw === null) {
    const old = record(legacyInput)
    const base = defaultPenSettings()
    return {
      ...base,
      tip: oneOf(old['pen'], PEN_TIP_ACTIONS, base.tip),
      side: [legacyAction(old['penButton'], base.side[0]), base.side[1], base.side[2]],
      eraser: legacyAction(old['penEraser'], base.eraser),
    }
  }
  const value = record(raw)
  const brand = oneOf(value['brand'], PEN_BRANDS, 'generic')
  const base = defaultPenSettings(brand)
  const hasEraser =
    typeof value['hasEraser'] === 'boolean' ? value['hasEraser'] : BRAND_PROFILES[brand].hasEraser
  const buttons = Array.isArray(value['buttons'])
    ? [...new Set(value['buttons'].filter((c) => (BUTTON_CODES as readonly unknown[]).includes(c)))]
        .slice(0, MAX_SIDE_BUTTONS)
        .map(Number)
    : base.buttons
  const side = Array.isArray(value['side']) ? (value['side'] as unknown[]) : []
  const defaults: PenSettings['side'] = ['pan', secondButtonDefault(hasEraser), 'none']
  return {
    brand,
    buttons,
    hasEraser,
    asMouse: value['asMouse'] === true,
    tip: oneOf(value['tip'], PEN_TIP_ACTIONS, base.tip),
    side: [
      oneOf(side[0], PEN_ACTIONS, defaults[0]),
      oneOf(side[1], PEN_ACTIONS, defaults[1]),
      oneOf(side[2], PEN_ACTIONS, defaults[2]),
    ],
    eraser: oneOf(value['eraser'], PEN_ACTIONS, base.eraser),
  }
}

// ---------------------------------------------------------------------------------------------
// Presses

/** The fields of a `PointerEvent` that tell what is pressing. */
export interface PointerInput {
  pointerType: string
  /** The button that changed: -1 on moves, 0 main, 1 middle, 2 right, 3/4 back and forward, 5 pen eraser. */
  button: number
  /** Buttons held, see `buttonBit`. */
  buttons: number
}

const BUTTON_BITS = [1, 4, 2, 8, 16, 32]

/** The bit of `PointerEvent.buttons` that goes with a `button` code; 0 for none. */
export const buttonBit = (button: number): number => BUTTON_BITS[button] ?? 0

/** A button that just went down, including one pressed while another was already held. */
export const isPress = ({ button, buttons }: PointerInput): boolean =>
  (buttons & buttonBit(button)) !== 0

/** The tip or the eraser end is on the tablet. Only a pen can press a button without touching. */
export const inContact = ({ pointerType, buttons }: PointerInput): boolean =>
  pointerType !== 'pen' || (buttons & (1 | 32)) !== 0

export type SideSource = 'side1' | 'side2' | 'side3'
/** `unassigned` is a pen or right mouse button the profile does not list. */
export type PressSource = InputSource | 'tip' | 'eraser' | SideSource | 'unassigned'

const SIDE_SOURCES: readonly SideSource[] = ['side1', 'side2', 'side3']

/**
 * Which input a press (or hover) is. A mouse only reaches the side buttons with its right button
 * (some drivers send it for a pen), unless the pen is known to be reported as a mouse. `null` for
 * what is not configurable, such as the middle button of a mouse, which always pans.
 */
export function pressSource(event: PointerInput, pen: PenSettings): PressSource | null {
  const { pointerType, button, buttons } = event
  if (pointerType === 'touch') return 'touch'
  const isPen = pointerType === 'pen'
  if (isPen && (button === 5 || (buttons & 32) !== 0)) return 'eraser'
  const eligible = (code: number): boolean => isPen || pen.asMouse || code === 2
  // The button that changed wins over the ones already held.
  const changed = pen.buttons.indexOf(button)
  if (changed >= 0 && eligible(button)) return SIDE_SOURCES[changed]!
  const held = pen.buttons.findIndex((code) => eligible(code) && (buttons & buttonBit(code)) !== 0)
  if (held >= 0) return SIDE_SOURCES[held]!
  if (button === 2 || (buttons & 2) !== 0) return 'unassigned'
  if (isPen && (button === 1 || (buttons & 4) !== 0)) return 'unassigned'
  if (button === 0 || (button === -1 && (buttons & ~1) === 0)) return isPen ? 'tip' : 'mouse'
  return null
}

export type PressAction = InputAction | PenAction

export interface Press {
  action: PressAction
  source: PressSource
  /** `button` code of the side button that decided the action. */
  code?: number
}

export interface PressSettings {
  input: InputMapping
  pen: PenSettings
}

/** Actions that happen once, when their button goes down. */
export const isClickAction = (action: PressAction): boolean =>
  action === 'toggleEraser' || action === 'undo' || action === 'redo'

const draws = (action: PressAction): boolean =>
  action === 'draw' || action === 'erase' || action === 'pen' || action === 'highlighter'

/** What a press does with the active tool; `null` when it is not one the app takes. */
export function resolvePress(
  event: PointerInput,
  { input, pen }: PressSettings,
  tool: Tool,
): Press | null {
  let source = pressSource(event, pen)
  if (!source) return null
  let action: PressAction = 'pan'
  let code: number | undefined
  const side = SIDE_SOURCES.indexOf(source as SideSource)
  if (side >= 0) {
    action = pen.side[side]!
    code = pen.buttons[side]
    // The tip touching while a click (or idle) button is held is still the tip.
    if (event.button === 0 && (isClickAction(action) || action === 'none')) {
      source = event.pointerType === 'pen' ? 'tip' : 'mouse'
      code = undefined
    }
  }
  if (source === 'tip') action = pen.tip
  else if (source === 'eraser') action = pen.eraser
  else if (source === 'mouse' || source === 'touch') action = input[source]
  // The hand tool turns everything that would draw into panning.
  if (tool === 'hand' && draws(action)) action = 'pan'
  else if (action === 'draw' && tool === 'eraser') action = 'erase'
  return { action, source, ...(code === undefined ? {} : { code }) }
}
