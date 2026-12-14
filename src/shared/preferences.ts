/** App preferences kept by the main process in `settings.json` (never in a notebook). */

import {
  DEFAULT_INPUT_MAPPING,
  defaultPenSettings,
  sanitizeInputMapping,
  sanitizePenSettings,
  type InputMapping,
  type PenSettings,
} from './input'
import { isPageTemplate, type PageTemplate } from './page-template'

export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

export interface Preferences {
  theme: ThemePreference
  /** Shows pages (and their ink) inverted while the dark theme is on. View only. */
  invertPages: boolean
  /** Mouse and touch. */
  input: InputMapping
  /** What the pen has and what each of its inputs does. */
  pen: PenSettings
  /** Template of the pages added without opening the dialog. */
  blankTemplate: PageTemplate
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  invertPages: false,
  input: DEFAULT_INPUT_MAPPING,
  pen: defaultPenSettings(),
  blankTemplate: 'plain',
}

export function sanitizePreferences(raw: unknown): Preferences {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const theme = value['theme'] as ThemePreference
  const blankTemplate = value['blankTemplate']
  return {
    theme: THEME_PREFERENCES.includes(theme) ? theme : DEFAULT_PREFERENCES.theme,
    invertPages: value['invertPages'] === true,
    input: sanitizeInputMapping(value['input']),
    pen: sanitizePenSettings(value['pen'], value['input']),
    blankTemplate: isPageTemplate(blankTemplate)
      ? blankTemplate
      : DEFAULT_PREFERENCES.blankTemplate,
  }
}
