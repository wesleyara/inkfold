import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en.json'
import { usePreferencesStore } from '@/stores/preferences'
import PenSettings from './PenSettings.vue'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => (document.body.innerHTML = ''))

async function render() {
  const wrapper = mount(PenSettings, {
    attachTo: document.body,
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  })
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof render>>

async function press(wrapper: Wrapper, button: number, buttons: number): Promise<void> {
  const area = wrapper.get('[data-testid="pen-test"]').element
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    pointerType: { value: 'pen' },
    button: { value: button },
    buttons: { value: buttons },
  })
  area.dispatchEvent(event)
  await flushPromises()
}

const click = async (wrapper: Wrapper, name: string): Promise<void> => {
  await wrapper
    .findAll('button')
    .find((b) => b.text() === name)!
    .trigger('click')
}

describe('PenSettings', () => {
  it('shows only the inputs the pen has', async () => {
    const wrapper = await render()
    const store = usePreferencesStore()
    store.setPen({ ...store.pen, buttons: [2], hasEraser: false })
    await flushPromises()
    expect(wrapper.find('[data-testid="pen-input-side1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pen-input-side2"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pen-input-eraser"]').exists()).toBe(false)
    expect(wrapper.find('[data-part="eraser"]').exists()).toBe(false)
  })

  it('names the input being pressed and lights it up in the drawing', async () => {
    const wrapper = await render()
    await press(wrapper, 1, 4)
    expect(wrapper.get('[role="status"]').text()).toBe('Detected: Side button 2')
    expect(wrapper.get('[data-part="side2"]').classes()).toContain('pen__part--active')
    await press(wrapper, 3, 8)
    expect(wrapper.get('[role="status"]').text()).toBe('Detected: Unknown button (code 3)')
  })

  it('detects the buttons of a pen in the order they are pressed', async () => {
    const wrapper = await render()
    const store = usePreferencesStore()
    await click(wrapper, 'Detect my pen')
    await press(wrapper, 1, 4)
    await press(wrapper, 1, 4)
    expect(wrapper.text()).toContain('already detected')
    await press(wrapper, 2, 2)
    await click(wrapper, 'No more buttons')
    await click(wrapper, 'My pen has no eraser end')
    expect(store.pen).toMatchObject({ buttons: [1, 2], hasEraser: false, asMouse: false })
    expect(store.pen.side).toEqual(['pan', 'erase', 'none'])
    expect(wrapper.text()).toContain('with 2 side buttons')
  })

  it('finds the eraser end', async () => {
    const wrapper = await render()
    await click(wrapper, 'Detect my pen')
    await click(wrapper, 'No more buttons')
    await press(wrapper, 5, 32)
    expect(usePreferencesStore().pen).toMatchObject({ buttons: [], hasEraser: true })
  })
})
