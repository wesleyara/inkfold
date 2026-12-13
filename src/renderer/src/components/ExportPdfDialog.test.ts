import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportPdf, ExportError } from '@shared/pdf-export'
import type { InkfoldApi } from '@shared/ipc'
import { createEmptyBoard } from '@shared/notebook'
import { createAppI18n } from '@/i18n'
import { useNotebookStore } from '@/stores/notebook'
import ExportPdfDialog from './ExportPdfDialog.vue'

vi.mock('@shared/pdf-export', async (original) => ({
  ...(await original<typeof import('@shared/pdf-export')>()),
  exportPdf: vi.fn(async () => new Uint8Array([1])),
}))
vi.mock('@/lib/thumbnail', () => ({
  renderThumbnail: vi.fn(async () => null),
  thumbnailKey: vi.fn(() => ''),
}))

const exported = vi.mocked(exportPdf)
const saveFileDialog = vi.fn<InkfoldApi['saveFileDialog']>()
const writeFile = vi.fn<InkfoldApi['writeFile']>()

const page = (id: string) =>
  ({ id, type: 'blank', template: 'plain', size: [100, 100], rotation: 0 }) as const

async function openDialog() {
  const notebook = useNotebookStore()
  await notebook.open('/home/me/Physics.inkfold')
  const wrapper = mount(ExportPdfDialog, {
    props: { open: false },
    global: { plugins: [createAppI18n('en')] },
    attachTo: document.body,
  })
  await wrapper.setProps({ open: true })
  await flushPromises()
  return wrapper
}

const element = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const button = (text: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

async function chooseRange(text: string): Promise<void> {
  element<HTMLInputElement>('input[value="range"]').click()
  await flushPromises()
  const input = element<HTMLInputElement>('input[aria-label="Pages"]')
  input.value = text
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  exported.mockClear()
  saveFileDialog.mockReset().mockResolvedValue('/tmp/out')
  writeFile.mockReset().mockResolvedValue()
  window.api = {
    saveFileDialog,
    writeFile,
    openNotebook: async (path: string) => ({
      ok: true,
      notebook: {
        id: 'n',
        path,
        board: { ...createEmptyBoard(), pages: [page('a'), page('b'), page('c')] },
        sources: {},
      },
    }),
  } as unknown as InkfoldApi
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('ExportPdfDialog', () => {
  it('exports the whole notebook next to it, adding the extension', async () => {
    await openDialog()
    button('Export 3 pages')!.click()
    await flushPromises()
    expect(saveFileDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: '/home/me/Physics.pdf' }),
    )
    expect(exported.mock.calls[0]![0].options).toEqual({ pages: null, annotations: true })
    expect(writeFile).toHaveBeenCalledWith('/tmp/out.pdf', new Uint8Array([1]))
    expect(document.body.textContent).toContain('Exported to /tmp/out.pdf')
  })

  it('passes the range and the annotations choice', async () => {
    await openDialog()
    await chooseRange('2-3')
    element<HTMLInputElement>('input[type="checkbox"]').click()
    await flushPromises()
    button('Export 2 pages')!.click()
    await flushPromises()
    expect(exported.mock.calls[0]![0].options).toEqual({ pages: [2, 3], annotations: false })
  })

  it('does not export a range outside the notebook', async () => {
    await openDialog()
    await chooseRange('9')
    expect(document.body.textContent).toContain('outside this notebook')
    expect(button('Export')!.disabled).toBe(true)
  })

  it('writes nothing when the save dialog is cancelled', async () => {
    saveFileDialog.mockResolvedValue(null)
    await openDialog()
    button('Export 3 pages')!.click()
    await flushPromises()
    expect(exported).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
    expect(button('Export 3 pages')).toBeDefined()
  })

  it('can be cancelled while the PDF is built', async () => {
    let finish = (): void => {}
    let signal: AbortSignal | undefined
    exported.mockImplementationOnce(
      (input) =>
        new Promise((resolve) => {
          signal = input.signal
          input.onProgress?.({ stage: 'pages', done: 1, total: 3 })
          finish = () => resolve(new Uint8Array([1]))
        }),
    )
    await openDialog()
    button('Export 3 pages')!.click()
    await flushPromises()
    expect(document.body.textContent).toContain('Preparing page 1 of 3')
    button('Cancel')!.click()
    await flushPromises()
    expect(signal!.aborted).toBe(true)
    expect(button('Export 3 pages')).toBeDefined()
    finish()
    await flushPromises()
    expect(document.body.textContent).not.toContain('Exported to')
  })

  it('explains why a protected source cannot be exported', async () => {
    exported.mockRejectedValueOnce(new ExportError('protected', 'exam.pdf'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openDialog()
    button('Export 3 pages')!.click()
    await flushPromises()
    expect(element('[role="alert"]').textContent).toContain('exam.pdf is protected')
    expect(writeFile).not.toHaveBeenCalled()
  })
})
