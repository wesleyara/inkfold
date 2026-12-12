import { mount } from '@vue/test-utils'
import { TooltipProvider } from 'reka-ui'
import { describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import type { RecentNotebook } from '@shared/ipc'
import { createAppI18n } from '@/i18n'
import OpenErrorAlert from './OpenErrorAlert.vue'
import RecentNotebookCard from './RecentNotebookCard.vue'

function mountWithApp(render: () => ReturnType<typeof h>) {
  return mount(
    defineComponent({ setup: () => () => h(TooltipProvider, null, { default: render }) }),
    { global: { plugins: [createAppI18n('en')] }, attachTo: document.body },
  )
}

const recent: RecentNotebook = {
  path: '/home/me/Physics.inkfold',
  name: 'Physics',
  lastOpenedAt: '2026-03-04T10:20:00.000Z',
  thumbnail: 'data:image/png;base64,AAAA',
  exists: true,
}

describe('RecentNotebookCard', () => {
  it('shows the name, date, path and thumbnail, and opens on click', async () => {
    const events: string[] = []
    const wrapper = mountWithApp(() =>
      h(RecentNotebookCard, {
        item: recent,
        onOpen: () => events.push('open'),
        onRemove: () => events.push('remove'),
      }),
    )
    const open = wrapper.get('.recent__open')
    expect(open.text()).toContain('Physics')
    expect(open.text()).toContain('Opened')
    expect(open.text()).toContain('/home/me/Physics.inkfold')
    expect(wrapper.get('img').attributes('src')).toBe(recent.thumbnail)
    await open.trigger('click')
    await wrapper.get('[aria-label="Remove Physics from the list"]').trigger('click')
    expect(events).toEqual(['open', 'remove'])
    wrapper.unmount()
  })

  it('flags a file that no longer exists', () => {
    const wrapper = mountWithApp(() =>
      h(RecentNotebookCard, { item: { ...recent, exists: false } }),
    )
    expect(wrapper.text()).toContain('File not found')
    expect(wrapper.find('img').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('OpenErrorAlert', () => {
  it.each([
    ['corrupt', 'damaged'],
    ['newer-version', 'newer version'],
    ['unreadable', 'permission'],
  ] as const)('explains %s errors without offering removal', (code, text) => {
    const wrapper = mountWithApp(() => h(OpenErrorAlert, { error: { code, path: '/x.inkfold' } }))
    expect(wrapper.get('[role="alert"]').text()).toContain(text)
    expect(wrapper.text()).not.toContain('Remove from list')
    wrapper.unmount()
  })

  it('offers to remove a missing file from the list', async () => {
    const removed: string[] = []
    const wrapper = mountWithApp(() =>
      h(OpenErrorAlert, {
        error: { code: 'not-found', path: '/gone.inkfold' },
        onRemove: (path: string) => removed.push(path),
      }),
    )
    expect(wrapper.text()).toContain('moved or deleted')
    const button = wrapper.findAll('button').find((b) => b.text() === 'Remove from list')
    await button!.trigger('click')
    expect(removed).toEqual(['/gone.inkfold'])
    wrapper.unmount()
  })
})
