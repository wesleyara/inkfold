/**
 * Keyboard shortcut formatting.
 *
 * Shortcuts are written once in a platform-neutral form such as `Mod+Shift+Z`
 * (`Mod` = Cmd on macOS, Ctrl elsewhere) and rendered per platform.
 */

export type Platform = 'mac' | 'other'

const MAC_SYMBOLS: Record<string, string> = {
  mod: '⌘',
  cmd: '⌘',
  meta: '⌘',
  ctrl: '⌃',
  alt: '⌥',
  option: '⌥',
  shift: '⇧',
}

const OTHER_NAMES: Record<string, string> = {
  mod: 'Ctrl',
  cmd: 'Ctrl',
  meta: 'Win',
  ctrl: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
}

const KEY_NAMES: Record<string, string> = {
  enter: '↵',
  return: '↵',
  escape: 'Esc',
  esc: 'Esc',
  space: 'Space',
  backspace: '⌫',
  delete: 'Del',
  tab: 'Tab',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  plus: '+',
  minus: '−',
}

export function detectPlatform(userAgent = globalThis.navigator?.userAgent ?? ''): Platform {
  return /Mac|iPhone|iPad/i.test(userAgent) ? 'mac' : 'other'
}

/** Splits `Mod+Shift+Z` into display keys: `['⌘', '⇧', 'Z']` or `['Ctrl', 'Shift', 'Z']`. */
export function formatShortcut(shortcut: string, platform: Platform = detectPlatform()): string[] {
  // Allow a literal "+" key at the end, e.g. "Mod++".
  const parts = shortcut
    .trim()
    .split(/\+(?!$)/)
    .map((p) => p.trim())
    .filter(Boolean)
  const modifiers = platform === 'mac' ? MAC_SYMBOLS : OTHER_NAMES
  return parts.map((part) => {
    const key = part.toLowerCase()
    return modifiers[key] ?? KEY_NAMES[key] ?? (part.length === 1 ? part.toUpperCase() : part)
  })
}

/** Accessible text for a shortcut, e.g. "Ctrl+Shift+Z". */
export function shortcutLabel(shortcut: string, platform: Platform = detectPlatform()): string {
  return formatShortcut(shortcut, platform).join(platform === 'mac' ? '' : '+')
}
