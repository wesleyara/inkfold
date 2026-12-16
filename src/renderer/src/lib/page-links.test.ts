import type { PDFDocumentProxy } from 'pdfjs-dist'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import fixture from '../../../../tests/fixtures/links.pdf?inline'
import { linkBox, readLinks } from './page-links'

const load = (): Promise<PDFDocumentProxy> => {
  const data = Uint8Array.from(atob(fixture.split(',')[1]!), (c) => c.charCodeAt(0))
  return getDocument({ data }).promise as Promise<PDFDocumentProxy>
}

describe('readLinks', () => {
  it('reads internal and external links, placed from the top of the page', async () => {
    const links = await readLinks(await load(), 1)
    expect(links.map((link) => link.target)).toEqual([
      { kind: 'page', sourcePage: 3 },
      { kind: 'page', sourcePage: 5 },
      { kind: 'page', sourcePage: 4 },
      { kind: 'url', url: 'https://example.com/docs' },
      { kind: 'url', url: 'mailto:someone@example.com' },
      { kind: 'url', url: 'file:///etc/hostname' },
    ])
    const [x, y, width, height] = links[0]!.rect
    expect([x, width, height]).toEqual([56, 240, 40])
    expect(y).toBeCloseTo(841.89 - 700, 2)
  })

  it('gives no links for a page without them', async () => {
    expect(await readLinks(await load(), 2)).toEqual([])
  })
})

describe('linkBox', () => {
  it('is in percent of the page box', () => {
    expect(linkBox([10, 20, 30, 40], [100, 200], 0)).toEqual({
      left: 10,
      top: 10,
      width: 30,
      height: 20,
    })
  })

  it('turns with the page', () => {
    const box = linkBox([10, 20, 30, 40], [100, 200], 90)
    expect(box.left).toBeCloseTo(70)
    expect(box.top).toBeCloseTo(10)
    expect(box.width).toBeCloseTo(20)
    expect(box.height).toBeCloseTo(30)
  })
})
