import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useI18n } from 'vue-i18n'
import { SUPPORTED_LOCALES, type AppLocale } from '@shared/locales'
import { createAppI18n, createLocaleController, messages, type LocaleBackend } from './index'

type Tree = { [key: string]: string | Tree }

/** Flattens nested messages into `a.b.c` keys. */
function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out[path] = value
    else Object.assign(out, flatten(value, path))
  }
  return out
}

/** Named placeholders such as `{language}` used by a message. */
function placeholders(message: string): string[] {
  return [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort()
}

const source = flatten(messages.en as Tree)

describe('locale files', () => {
  it.each(SUPPORTED_LOCALES.filter((l) => l !== 'en'))(
    '%s has exactly the same keys as en',
    (locale) => {
      const target = flatten(messages[locale] as Tree)
      const missing = Object.keys(source).filter((k) => !(k in target))
      const extra = Object.keys(target).filter((k) => !(k in source))
      expect(missing, `missing in ${locale}`).toEqual([])
      expect(extra, `unknown in ${locale}`).toEqual([])
    },
  )

  it.each(SUPPORTED_LOCALES)('%s has no empty messages and keeps placeholders', (locale) => {
    const target = flatten(messages[locale] as Tree)
    for (const [key, value] of Object.entries(target)) {
      expect(value.trim(), `${locale}: ${key} is empty`).not.toBe('')
      expect(placeholders(value), `${locale}: ${key} placeholders`).toEqual(
        placeholders(source[key] ?? ''),
      )
    }
  })

  it('the parity check reports a missing translation', () => {
    const broken = flatten({ ...messages.de, home: { newNotebook: 'Neu' } } as Tree)
    expect(Object.keys(source).filter((k) => !(k in broken))).toContain('home.recent')
  })
})

function fakeBackend(system: string, preferred: AppLocale | null = null) {
  return {
    getLocaleInfo: vi.fn(async () => ({ system, preferred })),
    setLocale: vi.fn(async () => {}),
  } satisfies LocaleBackend
}

describe('createLocaleController', () => {
  it('follows the system locale when there is no saved choice', async () => {
    const i18n = createAppI18n()
    const controller = createLocaleController(i18n, fakeBackend('pt-PT'))
    await controller.init()
    expect(controller.effective.value).toBe('pt-BR')
    expect(i18n.global.locale.value).toBe('pt-BR')
    expect(document.documentElement.lang).toBe('pt-BR')
  })

  it('prefers the saved choice over the system locale', async () => {
    const i18n = createAppI18n()
    const controller = createLocaleController(i18n, fakeBackend('en-US', 'de'))
    await controller.init()
    expect(i18n.global.locale.value).toBe('de')
  })

  it('switches immediately, persists, and can go back to following the system', async () => {
    const i18n = createAppI18n()
    const backend = fakeBackend('es-ES')
    const controller = createLocaleController(i18n, backend)
    await controller.init()

    await controller.setLocale('zh-CN')
    expect(i18n.global.locale.value).toBe('zh-CN')
    expect(backend.setLocale).toHaveBeenLastCalledWith('zh-CN')

    await controller.setLocale(null)
    expect(i18n.global.locale.value).toBe('es')
    expect(backend.setLocale).toHaveBeenLastCalledWith(null)
  })

  it('falls back to the browser language if the backend fails', async () => {
    const i18n = createAppI18n()
    const controller = createLocaleController(i18n, {
      getLocaleInfo: () => Promise.reject(new Error('no ipc')),
      setLocale: async () => {},
    })
    await controller.init()
    expect(SUPPORTED_LOCALES).toContain(controller.effective.value)
  })
})

describe('live switching', () => {
  it('updates mounted components without remounting', async () => {
    const i18n = createAppI18n()
    const controller = createLocaleController(i18n, fakeBackend('en-US'))
    await controller.init()

    const Label = defineComponent({
      setup() {
        const { t } = useI18n()
        return () => h('span', t('home.newNotebook'))
      },
    })
    const wrapper = mount(Label, { global: { plugins: [i18n] } })
    expect(wrapper.text()).toBe('New notebook')

    await controller.setLocale('fr')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe('Nouveau cahier')

    await controller.setLocale('zh-CN')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toBe('新建笔记本')
  })

  it('interpolates named placeholders', () => {
    const i18n = createAppI18n('pt-BR')
    expect(i18n.global.t('settings.followSystem', { language: 'English' })).toBe(
      'Padrão do sistema (English)',
    )
  })
})
