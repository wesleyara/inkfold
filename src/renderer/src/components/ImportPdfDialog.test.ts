import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { TooltipProvider } from 'reka-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import type { InkfoldApi } from '@shared/ipc'
import { createAppI18n } from '@/i18n'
import { useNotebookStore } from '@/stores/notebook'
import ImportPdfDialog, { type IncomingPdf } from './ImportPdfDialog.vue'

const mocks = vi.hoisted(() => ({ pages: new Map<string, number>() }))

vi.mock('@/lib/thumbnail', () => ({ renderThumbnail: vi.fn(), thumbnailKey: vi.fn() }))
vi.mock('@/lib/pdf', () => {
  class PdfLoadError extends Error {
    constructor(
      readonly code: 'password' | 'invalid',
      message: string,
    ) {
      super(message)
    }
  }
  return {
    PdfLoadError,
    destroyPdf: vi.fn(async () => {}),
    renderPageToCanvas: vi.fn(async () => {}),
    // The fake "PDF" is its file name: `locked` and `broken` fail, the rest have `pages` pages.
    loadPdf: vi.fn(async (bytes: Uint8Array) => {
      const name = new TextDecoder().decode(bytes)
      if (name === 'locked') throw new PdfLoadError('password', 'No password given')
      if (name === 'broken') throw new PdfLoadError('invalid', 'Invalid PDF structure')
      return { numPages: mocks.pages.get(name) ?? 5, loadingTask: { destroy: vi.fn() } }
    }),
  }
})

const file = (name: string): IncomingPdf => ({
  name: `${name}.pdf`,
  bytes: new TextEncoder().encode(name),
})

let addNotebookSource: ReturnType<typeof vi.fn>

async function mountDialog(incoming: IncomingPdf[], existingPages = 0) {
  setActivePinia(createPinia())
  const store = useNotebookStore()
  store.id = 'n1'
  store.board = {
    schemaVersion: 1,
    sources: [],
    pages: Array.from({ length: existingPages }, (_, i) => ({
      id: `p${i}`,
      type: 'blank' as const,
      template: 'plain',
      size: [100, 100] as [number, number],
      rotation: 0 as const,
    })),
    objects: [],
    tags: [],
    preferences: {},
  }
  const open = ref(false)
  const files = ref<IncomingPdf[]>([])
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(TooltipProvider, null, {
          default: () =>
            h(ImportPdfDialog, {
              open: open.value,
              incoming: files.value,
              'onUpdate:open': (v: boolean) => (open.value = v),
            }),
        }),
    }),
    { global: { plugins: [createAppI18n('en')] }, attachTo: document.body },
  )
  // Open first, then hand over the files, as NotebookPage does.
  open.value = true
  await nextTick()
  files.value = incoming
  await flushPromises()
  const dialog = wrapper
  return { wrapper, dialog, store }
}

const body = (): HTMLElement => document.body
const thumb = (n: number): HTMLElement =>
  body().querySelector<HTMLElement>(`[aria-label="Page ${n}"]`)!
const rangeInput = (): HTMLInputElement =>
  body().querySelector<HTMLInputElement>('input[type="text"]')!
const confirmButton = (): HTMLButtonElement =>
  [...body().querySelectorAll('button')].find((b) => /^Import/.test(b.textContent ?? ''))!

async function type(text: string): Promise<void> {
  rangeInput().value = text
  rangeInput().dispatchEvent(new Event('input'))
  await nextTick()
}

beforeEach(() => {
  document.body.innerHTML = ''
  mocks.pages.clear()
  addNotebookSource = vi.fn(async (_id: string, bytes: Uint8Array) =>
    new TextDecoder().decode(bytes).padEnd(64, '0'),
  )
  window.api = { addNotebookSource } as unknown as InkfoldApi
})

describe('ImportPdfDialog', () => {
  it('shows one thumbnail per page and selects with clicks and shift-click', async () => {
    const { wrapper } = await mountDialog([file('a')])
    expect(body().querySelectorAll('[data-testid="import-thumbs"] button')).toHaveLength(5)
    thumb(2).click()
    await nextTick()
    thumb(4).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await nextTick()
    expect(rangeInput().value).toBe('2-4')
    expect(thumb(3).getAttribute('aria-pressed')).toBe('true')
    thumb(3).click()
    await nextTick()
    expect(rangeInput().value).toBe('2, 4')
    wrapper.unmount()
  })

  it('keeps the thumbnails and the range field in step', async () => {
    const { wrapper } = await mountDialog([file('a')])
    await type('1, 3-4')
    expect(
      ['1', '2', '3', '4', '5'].map((n) => thumb(Number(n)).getAttribute('aria-pressed')),
    ).toEqual(['true', 'false', 'true', 'true', 'false'])
    expect(confirmButton().textContent).toBe('Import 3 pages')
    wrapper.unmount()
  })

  it('reports a bad range and blocks the import until it is fixed', async () => {
    const { wrapper } = await mountDialog([file('a')])
    await type('2, 9')
    expect(body().textContent).toContain('“9” is outside this PDF, which has 5 pages.')
    expect(confirmButton().disabled).toBe(true)
    await type('2, x')
    expect(body().textContent).toContain('Use page numbers and ranges')
    await type('4-2')
    expect(body().textContent).toContain('ends before it starts')
    await type('2')
    expect(confirmButton().disabled).toBe(false)
    wrapper.unmount()
  })

  it('explains a password protected or invalid PDF and still imports the others', async () => {
    const { wrapper, store } = await mountDialog([file('locked'), file('broken'), file('ok')])
    const alert = body().querySelector('[role="alert"]')!
    expect(alert.textContent).toContain('locked.pdf is protected by a password')
    expect(alert.textContent).toContain('broken.pdf is not a valid PDF')
    await type('2')
    confirmButton().click()
    await flushPromises()
    expect(addNotebookSource).toHaveBeenCalledTimes(1)
    expect(store.board!.pages).toHaveLength(1)
    wrapper.unmount()
  })

  it('imports the selection of every PDF, in the order they were added', async () => {
    mocks.pages.set('one', 1)
    const { wrapper, store } = await mountDialog([file('one'), file('two')])
    // a one page PDF is preselected; pick page 3 of the second
    const chips = [...body().querySelectorAll<HTMLButtonElement>('.import__chip')]
    chips[1]!.click()
    await nextTick()
    await type('3')
    expect(confirmButton().textContent).toBe('Import 2 pages')
    confirmButton().click()
    await flushPromises()
    expect(store.board!.pages.map((p) => p.type === 'pdf' && p.sourcePage)).toEqual([1, 3])
    expect(store.board!.sources.map((s) => s.name)).toEqual(['one.pdf', 'two.pdf'])
    wrapper.unmount()
  })

  it('offers the position only when the notebook already has pages', async () => {
    const empty = await mountDialog([file('a')])
    expect(body().querySelector('fieldset')).toBeNull()
    empty.wrapper.unmount()

    const { wrapper, store } = await mountDialog([file('a')], 2)
    expect(body().querySelector('fieldset')).not.toBeNull()
    const before = body().querySelector<HTMLInputElement>('input[value="before"]')!
    before.click()
    await nextTick()
    store.currentPageIndex = 1
    await type('5')
    confirmButton().click()
    await flushPromises()
    expect(store.board!.pages.map((p) => p.id)[0]).toBe('p0')
    expect(store.board!.pages[1]).toMatchObject({ type: 'pdf', sourcePage: 5 })
    wrapper.unmount()
  })

  it('removes a PDF from the list', async () => {
    const { wrapper } = await mountDialog([file('a'), file('b')])
    body().querySelector<HTMLButtonElement>('[aria-label="Remove a.pdf"]')!.click()
    await nextTick()
    expect(body().querySelectorAll('.import__chip')).toHaveLength(1)
    wrapper.unmount()
  })
})
