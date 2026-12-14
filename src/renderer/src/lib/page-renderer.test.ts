import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlankPage, PdfPage } from '@shared/notebook'
import { pageBitmapKey, PageRenderer } from './page-renderer'

const fake = vi.hoisted(() => ({
  loads: 0,
  renders: 0,
  destroyed: 0,
}))

vi.mock('./pdf', () => ({
  loadPdf: vi.fn(async () => {
    fake.loads += 1
    return {
      getPage: async () => ({
        rotate: 0,
        getViewport: ({ scale = 1, rotation = 0 }: { scale?: number; rotation?: number }) => {
          const [w, h] = rotation % 180 === 0 ? [100, 200] : [200, 100]
          return { width: w * scale, height: h * scale }
        },
        render: () => {
          fake.renders += 1
          return { promise: Promise.resolve() }
        },
      }),
    }
  }),
  destroyPdf: vi.fn(async () => {
    fake.destroyed += 1
  }),
}))

const HASH = 'a'.repeat(64)
const pdfPage = (sourcePage: number, rotation: PdfPage['rotation'] = 0): PdfPage => ({
  id: `p${sourcePage}`,
  type: 'pdf',
  source: 's1',
  sourcePage,
  rotation,
})
const blank: BlankPage = { id: 'b', type: 'blank', template: 'grid', size: [300, 400], rotation: 0 }

function renderer(): PageRenderer {
  return new PageRenderer((page) =>
    page.source === 's1' ? { hash: HASH, bytes: new Uint8Array([1]) } : null,
  )
}

beforeEach(() => {
  fake.loads = 0
  fake.renders = 0
  fake.destroyed = 0
})

describe('pageBitmapKey', () => {
  it('identifies a PDF page by content, page and rotation', () => {
    expect(pageBitmapKey(pdfPage(2), HASH)).toBe(`pdf:${HASH}:2:0`)
    expect(pageBitmapKey(pdfPage(2, 90), HASH)).not.toBe(pageBitmapKey(pdfPage(2), HASH))
    expect(pageBitmapKey(pdfPage(2), null)).toBeNull()
  })

  it('lets identical blank pages share a bitmap', () => {
    expect(pageBitmapKey({ ...blank, id: 'other' })).toBe(pageBitmapKey(blank))
    expect(pageBitmapKey({ ...blank, template: 'lined' })).not.toBe(pageBitmapKey(blank))
  })
})

describe('PageRenderer', () => {
  it('knows blank page sizes right away and reads PDF sizes once per page', async () => {
    const r = renderer()
    expect(r.baseSize(blank)).toEqual([300, 400])
    expect(r.baseSize(pdfPage(1))).toBeNull()
    expect(await r.loadBaseSize(pdfPage(1))).toEqual([100, 200])
    expect(r.baseSize(pdfPage(1))).toEqual([100, 200])
    expect(await r.loadBaseSize(pdfPage(2))).toEqual([100, 200])
    expect(fake.loads).toBe(1)
  })

  it('has no size or bitmap for a page whose PDF is missing', async () => {
    const r = renderer()
    const orphan = { ...pdfPage(1), source: 'gone' }
    expect(await r.loadBaseSize(orphan)).toBeNull()
    expect(await r.render(orphan, 256)).toBeNull()
  })

  it('renders a PDF page at the asked width and serves it from the cache after', async () => {
    const r = renderer()
    const first = await r.render(pdfPage(1), 256)
    expect(first?.width).toBe(256)
    expect(first?.height).toBe(512)
    expect(await r.render(pdfPage(1), 256)).toBe(first)
    expect(fake.renders).toBe(1)
    // the user's rotation turns the bitmap
    expect((await r.render(pdfPage(1, 90), 256))?.height).toBe(128)
  })

  it('skips a render that is no longer wanted', async () => {
    const r = renderer()
    const controller = new AbortController()
    controller.abort()
    expect(await r.render(pdfPage(1), 256, controller.signal)).toBeNull()
    expect(fake.renders).toBe(0)
  })

  it('runs renders a few at a time and still finishes all of them', async () => {
    const r = renderer()
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => r.render(pdfPage(n), 128)))
    expect(results.every((c) => c?.width === 128)).toBe(true)
    expect(fake.renders).toBe(5)
  })

  it('frees the PDFs and the cache when destroyed', async () => {
    const r = renderer()
    await r.render(pdfPage(1), 128)
    await r.destroy()
    expect(fake.destroyed).toBe(1)
    expect(r.cache.size).toBe(0)
    expect(await r.render(pdfPage(1), 128)).toBeNull()
  })
})
