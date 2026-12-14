import { flushPromises, mount } from '@vue/test-utils'
import { PenLine, Eraser, Highlighter } from 'lucide-vue-next'
import { TooltipProvider } from 'reka-ui'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref, type Component } from 'vue'
import Button from './Button.vue'
import ColorInput from './ColorInput.vue'
import ColorSwatch from './ColorSwatch.vue'
import ColorSwatchGroup from './ColorSwatchGroup.vue'
import ContextMenu from './ContextMenu.vue'
import ContextMenuItem from './ContextMenuItem.vue'
import ContextMenuSub from './ContextMenuSub.vue'
import IconButton from './IconButton.vue'
import Input from './Input.vue'
import Kbd from './Kbd.vue'
import Popover from './Popover.vue'
import SizePresetGroup from './SizePresetGroup.vue'
import Select from './Select.vue'
import Slider from './Slider.vue'
import ToolGroup from './ToolGroup.vue'
import Tooltip from './Tooltip.vue'
import Toolbar from './Toolbar.vue'

/** Mounts `render` inside the providers the app installs at the root. */
function mountInApp(render: () => ReturnType<typeof h>) {
  return mount(
    defineComponent({ setup: () => () => h(TooltipProvider, null, { default: render }) }),
    { attachTo: document.body },
  )
}

describe('Button', () => {
  it('emits clicks and defaults to type="button"', async () => {
    const wrapper = mount(Button, { slots: { default: 'Save' } })
    expect(wrapper.attributes('type')).toBe('button')
    await wrapper.trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('is disabled and busy while loading', () => {
    const wrapper = mount(Button, { props: { loading: true }, slots: { default: 'Export' } })
    expect(wrapper.attributes('disabled')).toBeDefined()
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.find('.btn__spinner').exists()).toBe(true)
  })

  it('applies variant and size classes', () => {
    const wrapper = mount(Button, { props: { variant: 'danger', size: 'sm' } })
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['btn--danger', 'btn--sm']))
  })
})

describe('Kbd', () => {
  it('renders one key per part with an accessible label', () => {
    const wrapper = mount(Kbd, { props: { shortcut: 'Mod+Shift+Z', platform: 'other' } })
    expect(wrapper.findAll('.kbd__key').map((k) => k.text())).toEqual(['Ctrl', 'Shift', 'Z'])
    expect(wrapper.attributes('aria-label')).toBe('Ctrl+Shift+Z')
  })
})

describe('IconButton', () => {
  it('uses the label as accessible name and reflects pressed state', () => {
    const wrapper = mountInApp(() =>
      h(IconButton, { label: 'Undo', pressed: true }, () => h(PenLine)),
    )
    const button = wrapper.get('button')
    expect(button.attributes('aria-label')).toBe('Undo')
    expect(button.attributes('aria-pressed')).toBe('true')
    wrapper.unmount()
  })

  it('forwards click listeners and attributes to the button', async () => {
    let clicks = 0
    const wrapper = mountInApp(() =>
      h(IconButton, { label: 'Theme', 'data-testid': 'theme', onClick: () => clicks++ }, () =>
        h(PenLine),
      ),
    )
    const button = wrapper.get('[data-testid="theme"]')
    expect(button.element.tagName).toBe('BUTTON')
    await button.trigger('click')
    expect(clicks).toBe(1)
    wrapper.unmount()
  })

  it('omits aria-pressed when not a toggle', () => {
    const wrapper = mountInApp(() => h(IconButton, { label: 'Undo' }, () => h(PenLine)))
    expect(wrapper.get('button').attributes('aria-pressed')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('ColorSwatch', () => {
  it('shows a readable check mark only when selected', () => {
    const light = mount(ColorSwatch, {
      props: { color: '#ffe066', label: 'Yellow', selected: true },
    })
    expect(light.find('.swatch__check').attributes('style')).toContain('color: #10141c')
    expect(light.attributes('aria-label')).toBe('Yellow')

    const dark = mount(ColorSwatch, {
      props: { color: '#1d2330', label: 'Graphite', selected: true },
    })
    expect(dark.find('.swatch__check').attributes('style')).toContain('color: #ffffff')

    const idle = mount(ColorSwatch, { props: { color: '#1d2330', label: 'Graphite' } })
    expect(idle.find('.swatch__check').exists()).toBe(false)
  })
})

describe('ColorSwatchGroup', () => {
  const options = [
    { color: '#1d2330', label: 'Graphite' },
    { color: '#2c55c9', label: 'Cobalt' },
  ]

  it('selects a color on click and never deselects the current one', async () => {
    const value = ref('#1d2330')
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(ColorSwatchGroup, {
            options,
            label: 'Ink color',
            modelValue: value.value,
            'onUpdate:modelValue': (v: string) => (value.value = v),
          }),
      }),
    )
    const [graphite, cobalt] = wrapper.findAll('button')
    await cobalt!.trigger('click')
    expect(value.value).toBe('#2c55c9')

    await cobalt!.trigger('click')
    expect(value.value).toBe('#2c55c9')
    await nextTick()
    expect(cobalt!.attributes('data-selected')).toBeDefined()
    expect(graphite!.attributes('data-selected')).toBeUndefined()
  })
})

describe('ToolGroup', () => {
  type Tool = 'pen' | 'highlighter' | 'eraser'
  const items: { value: Tool; label: string; icon: Component; shortcut?: string }[] = [
    { value: 'pen', label: 'Pen', icon: PenLine, shortcut: 'P' },
    { value: 'highlighter', label: 'Highlighter', icon: Highlighter },
    { value: 'eraser', label: 'Eraser', icon: Eraser },
  ]

  it('keeps exactly one tool active', async () => {
    const tool = ref<Tool>('pen')
    const wrapper = mountInApp(() =>
      h(Toolbar, { label: 'Tools' }, () =>
        h(ToolGroup, {
          items,
          modelValue: tool.value,
          'onUpdate:modelValue': (v: string) => (tool.value = v as Tool),
        }),
      ),
    )
    const buttons = wrapper.findAll('[aria-label="Highlighter"], [aria-label="Pen"]')
    const pen = wrapper.get('[aria-label="Pen"]')
    const highlighter = wrapper.get('[aria-label="Highlighter"]')
    expect(buttons).toHaveLength(2)

    await highlighter.trigger('click')
    expect(tool.value).toBe('highlighter')

    // Clicking the active tool again must not clear the selection.
    await highlighter.trigger('click')
    expect(tool.value).toBe('highlighter')
    await nextTick()
    expect(highlighter.attributes('aria-pressed')).toBe('true')
    expect(pen.attributes('aria-pressed')).toBe('false')
    wrapper.unmount()
  })

  it('exposes the toolbar with its accessible name', () => {
    const wrapper = mountInApp(() =>
      h(Toolbar, { label: 'Drawing tools' }, () =>
        h(ToolGroup, { items, modelValue: 'pen' as Tool }),
      ),
    )
    const toolbar = wrapper.get('[role="toolbar"]')
    expect(toolbar.attributes('aria-label')).toBe('Drawing tools')
    wrapper.unmount()
  })
})

describe('Slider', () => {
  it('shows the formatted value and exposes it as aria-valuetext', async () => {
    const wrapper = mount(Slider, {
      attachTo: document.body,
      props: {
        label: 'Stroke width',
        modelValue: 2.5,
        min: 0.5,
        max: 12,
        step: 0.5,
        showValue: true,
        formatValue: (v: number) => `${v.toFixed(1)} pt`,
      },
    })
    await flushPromises()
    expect(wrapper.get('output').text()).toBe('2.5 pt')
    const thumb = wrapper.get('[role="slider"]')
    expect(thumb.attributes('aria-label')).toBe('Stroke width')
    expect(thumb.attributes('aria-valuetext')).toBe('2.5 pt')
    expect(thumb.attributes('aria-valuenow')).toBe('2.5')
    wrapper.unmount()
  })

  it('emits a single number when moved with the keyboard', async () => {
    const wrapper = mount(Slider, {
      attachTo: document.body,
      props: { label: 'Opacity', modelValue: 40, step: 5 },
    })
    await flushPromises()
    await wrapper.get('[role="slider"]').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([45])
    wrapper.unmount()
  })
})

describe('Input', () => {
  it('links label, input and hint', () => {
    const wrapper = mount(Input, { props: { label: 'Title', hint: 'Shown in recents' } })
    const input = wrapper.get('input')
    const id = input.attributes('id')!
    expect(wrapper.get('label').attributes('for')).toBe(id)
    expect(input.attributes('aria-describedby')).toBe(`${id}-message`)
    expect(input.attributes('aria-invalid')).toBeUndefined()
  })

  it('marks the field invalid and shows the error instead of the hint', () => {
    const wrapper = mount(Input, {
      props: { label: 'Range', hint: 'e.g. 3-12', error: 'Invalid range' },
    })
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('.field__message').text()).toBe('Invalid range')
  })

  it('uses aria-label when there is no visible label', async () => {
    const wrapper = mount(Input, { props: { ariaLabel: 'Search' } })
    const input = wrapper.get('input')
    expect(input.attributes('aria-label')).toBe('Search')
    await input.setValue('contract')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['contract'])
  })
})

describe('ColorInput', () => {
  it('is a named native color picker', async () => {
    const wrapper = mount(ColorInput, { props: { label: 'Custom color', modelValue: '#2c55c9' } })
    expect(wrapper.attributes('type')).toBe('color')
    expect(wrapper.attributes('aria-label')).toBe('Custom color')
    await wrapper.setValue('#c0392b')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['#c0392b'])
  })
})

describe('Popover', () => {
  it('opens a named panel from its trigger', async () => {
    const wrapper = mount(Popover, {
      attachTo: document.body,
      props: { label: 'Tool options' },
      slots: { trigger: () => h(Button, null, { default: () => 'Open' }), default: () => 'Body' },
    })
    expect(document.querySelector('.popover')).toBeNull()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    const panel = document.querySelector('.popover')!
    expect(panel.getAttribute('aria-label')).toBe('Tool options')
    expect(panel.textContent).toContain('Body')
    wrapper.unmount()
  })
})

describe('Select', () => {
  it('names the trigger and shows the chosen option', async () => {
    const wrapper = mount(Select, {
      props: {
        modelValue: 'b',
        label: 'Theme',
        options: [
          { value: 'a', label: 'Light' },
          { value: 'b', label: 'Dark' },
        ],
      },
      attachTo: document.body,
    })
    await flushPromises()
    const trigger = wrapper.get('[role="combobox"]')
    expect(trigger.attributes('aria-label')).toBe('Theme')
    expect(trigger.text()).toContain('Dark')
    wrapper.unmount()
  })
})

describe('ToolGroup variants', () => {
  type Tool = 'pen' | 'eraser'

  function mountWithVariants() {
    const tool = ref<Tool>('pen')
    const picked: string[] = []
    const items = [
      { value: 'pen' as Tool, label: 'Pen', icon: PenLine },
      {
        value: 'eraser' as Tool,
        label: 'Eraser',
        icon: Eraser,
        variants: {
          label: 'Eraser type',
          selected: 'area',
          options: [
            { value: 'area', label: 'Standard', icon: Eraser },
            { value: 'stroke', label: 'Strokes', icon: Eraser },
          ],
        },
      },
    ]
    const wrapper = mountInApp(() =>
      h(Toolbar, { label: 'Tools' }, () =>
        h(ToolGroup, {
          items,
          modelValue: tool.value,
          'onUpdate:modelValue': (v: string) => (tool.value = v as Tool),
          onVariant: (_tool: string, variant: string) => picked.push(variant),
        }),
      ),
    )
    const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
    return { wrapper, tool, picked, radios }
  }

  it('selects on the first click and opens the variants on the next one', async () => {
    const { wrapper, tool, picked, radios } = mountWithVariants()
    const eraser = wrapper.get('[aria-label="Eraser"]')

    await eraser.trigger('click')
    await flushPromises()
    expect(tool.value).toBe('eraser')
    expect(radios()).toHaveLength(0)

    await eraser.trigger('click')
    await flushPromises()
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    radios()[1]!.click()
    await flushPromises()
    expect(picked).toEqual(['stroke'])
    wrapper.unmount()
  })

  it('opens with the side button, selecting the tool', async () => {
    const { wrapper, tool, radios } = mountWithVariants()
    await wrapper.get('[aria-label="Eraser"]').trigger('contextmenu')
    await flushPromises()
    expect(tool.value).toBe('eraser')
    expect(radios()).toHaveLength(2)
    wrapper.unmount()
  })
})

describe('Tooltip', () => {
  it('shows nothing once disabled, even if it was open', async () => {
    const disabled = ref(false)
    const wrapper = mountInApp(() =>
      h(
        Tooltip,
        { content: 'Eraser', disabled: disabled.value },
        { default: () => h('button', 'Trigger') },
      ),
    )
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    await wrapper.get('button').trigger('focus')
    await flushPromises()
    expect(document.querySelector('.tooltip')).not.toBeNull()

    disabled.value = true
    await flushPromises()
    expect(document.querySelector('.tooltip')).toBeNull()
    wrapper.unmount()
  })
})

describe('SizePresetGroup', () => {
  it('marks the current size and keeps it when clicked again', async () => {
    const size = ref(16)
    const wrapper = mountInApp(() =>
      h(Toolbar, { label: 'Tools' }, () =>
        h(SizePresetGroup, {
          options: [
            { value: 8, label: 'Fine' },
            { value: 16, label: 'Medium' },
          ],
          label: 'Size',
          max: 60,
          modelValue: size.value,
          'onUpdate:modelValue': (v: number) => (size.value = v),
        }),
      ),
    )
    const medium = wrapper.get('[aria-label="Medium"]')
    expect(medium.attributes('aria-pressed')).toBe('true')
    await medium.trigger('click')
    expect(size.value).toBe(16)
    await wrapper.get('[aria-label="Fine"]').trigger('click')
    expect(size.value).toBe(8)
    wrapper.unmount()
  })
})

describe('ContextMenuSub', () => {
  const press = async (element: Element, key: string): Promise<void> => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await flushPromises()
  }

  it('is a menu item that opens its own menu from the keyboard', async () => {
    const wrapper = mountInApp(() =>
      h(ContextMenu, null, {
        trigger: () => h('div', { class: 'target' }, 'Page'),
        default: () =>
          h(ContextMenuSub, { label: 'Insert' }, () => h(ContextMenuItem, null, () => 'Plain')),
      }),
    )
    await wrapper.find('.target').trigger('contextmenu')
    await flushPromises()
    const trigger = document.querySelector<HTMLElement>('[role="menuitem"]')!
    expect(trigger.textContent).toContain('Insert')
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    trigger.focus()
    await press(trigger, 'ArrowRight')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(2)
    expect(document.body.textContent).toContain('Plain')
    wrapper.unmount()
  })
})

describe('Tooltip focus', () => {
  it('shows on keyboard navigation, not when the focus is given back', async () => {
    const wrapper = mountInApp(() =>
      h(Tooltip, { content: 'Preferences' }, () => h('button', { class: 'target' })),
    )
    const target = wrapper.find('.target')
    const focusAfter = async (key: string): Promise<void> => {
      await target.trigger('blur')
      await new Promise((resolve) => setTimeout(resolve))
      document.dispatchEvent(new KeyboardEvent('keydown', { key }))
      await target.trigger('focus')
      await flushPromises()
    }

    await focusAfter('Escape')
    expect(document.querySelector('.tooltip')).toBeNull()
    await focusAfter('Tab')
    expect(document.querySelector('.tooltip')?.textContent).toContain('Preferences')
    wrapper.unmount()
  })
})
