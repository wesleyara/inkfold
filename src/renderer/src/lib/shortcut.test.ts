import { describe, expect, it } from 'vitest'
import { detectPlatform, formatShortcut, matchesShortcut, shortcutLabel } from './shortcut'

describe('formatShortcut', () => {
  it('uses symbols on macOS', () => {
    expect(formatShortcut('Mod+Shift+Z', 'mac')).toEqual(['⌘', '⇧', 'Z'])
    expect(formatShortcut('Alt+Ctrl+p', 'mac')).toEqual(['⌥', '⌃', 'P'])
  })

  it('uses names elsewhere', () => {
    expect(formatShortcut('Mod+Shift+Z', 'other')).toEqual(['Ctrl', 'Shift', 'Z'])
    expect(formatShortcut('Alt+F4', 'other')).toEqual(['Alt', 'F4'])
  })

  it('maps named keys and keeps a trailing literal plus', () => {
    expect(formatShortcut('Escape', 'other')).toEqual(['Esc'])
    expect(formatShortcut('Mod+ArrowUp', 'other')).toEqual(['Ctrl', '↑'])
    expect(formatShortcut('Mod++', 'other')).toEqual(['Ctrl', '+'])
    expect(formatShortcut('Mod+Plus', 'mac')).toEqual(['⌘', '+'])
  })
})

describe('shortcutLabel', () => {
  it('joins keys per platform', () => {
    expect(shortcutLabel('Mod+Shift+Z', 'other')).toBe('Ctrl+Shift+Z')
    expect(shortcutLabel('Mod+Shift+Z', 'mac')).toBe('⌘⇧Z')
  })
})

describe('detectPlatform', () => {
  it('detects macOS from the user agent', () => {
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('mac')
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('other')
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other')
  })
})

describe('matchesShortcut', () => {
  const ev = (
    key: string,
    mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {},
  ) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  })

  it('maps Mod to Ctrl or Cmd per platform', () => {
    expect(matchesShortcut(ev('s', { ctrlKey: true }), 'Mod+S', 'other')).toBe(true)
    expect(matchesShortcut(ev('s', { metaKey: true }), 'Mod+S', 'mac')).toBe(true)
    expect(matchesShortcut(ev('s', { metaKey: true }), 'Mod+S', 'other')).toBe(false)
  })

  it('requires the exact modifiers', () => {
    expect(
      matchesShortcut(ev('S', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+S', 'other'),
    ).toBe(true)
    expect(matchesShortcut(ev('S', { ctrlKey: true, shiftKey: true }), 'Mod+S', 'other')).toBe(
      false,
    )
    expect(matchesShortcut(ev('o'), 'Mod+O', 'other')).toBe(false)
  })
})
