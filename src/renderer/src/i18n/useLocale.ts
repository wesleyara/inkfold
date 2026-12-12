import { inject, type InjectionKey } from 'vue'
import type { LocaleController } from './index'

export const LOCALE_CONTROLLER: InjectionKey<LocaleController> = Symbol('locale-controller')

/** Access to the app's locale state (current language, switching, follow system). */
export function useLocale(): LocaleController {
  const controller = inject(LOCALE_CONTROLLER)
  if (!controller) throw new Error('useLocale() called outside the app (no locale controller)')
  return controller
}
