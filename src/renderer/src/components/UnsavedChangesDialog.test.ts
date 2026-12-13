import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en.json'
import UnsavedChangesDialog from './UnsavedChangesDialog.vue'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => (document.body.innerHTML = ''))

async function render(saving = false) {
  const wrapper = mount(UnsavedChangesDialog, {
    props: { open: true, saving },
    attachTo: document.body,
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  })
  await flushPromises()
  return wrapper
}

const button = (name: string): HTMLButtonElement =>
  Array.from(document.querySelectorAll('button')).find(
    (el) => el.textContent?.trim() === name || el.getAttribute('aria-label') === name,
  )!

describe('UnsavedChangesDialog', () => {
  it('reports the choice', async () => {
    const wrapper = await render()
    button(en.common.save).click()
    button(en.closePrompt.discard).click()
    button(en.common.cancel).click()
    button(en.common.close).click()
    expect(wrapper.emitted('save')).toHaveLength(1)
    expect(wrapper.emitted('discard')).toHaveLength(1)
    expect(wrapper.emitted('cancel')).toHaveLength(2)
  })

  it('blocks the actions while saving', async () => {
    await render(true)
    for (const name of [en.common.save, en.closePrompt.discard, en.common.cancel]) {
      expect(button(name).disabled).toBe(true)
    }
  })
})
