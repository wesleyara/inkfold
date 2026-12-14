import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { buildPattern, PAGE_PRESETS, PAGE_TEMPLATES, patternColor } from './page-template'
import { drawTemplateOnPdfPage, type PdfPageLike } from './page-template-pdf'

const A4 = [...PAGE_PRESETS.a4] as [number, number]

function recorder() {
  const calls = { rects: [] as unknown[], lines: [] as unknown[], circles: [] as unknown[] }
  const page: PdfPageLike = {
    drawRectangle: (o) => calls.rects.push(o),
    drawLine: (o) => calls.lines.push(o),
    drawCircle: (o) => calls.circles.push(o),
  }
  return { page, calls }
}

describe('drawTemplateOnPdfPage', () => {
  it.each(PAGE_TEMPLATES)('draws the same primitives as the screen for %s', (template) => {
    const { page, calls } = recorder()
    drawTemplateOnPdfPage(page, A4, template, '#fff8e1', 25)
    const pattern = buildPattern(template, A4, 25)
    expect(calls.rects).toHaveLength(1)
    expect(calls.lines).toHaveLength(pattern.lines.length)
    expect(calls.circles).toHaveLength(pattern.dots.length)
  })

  it('flips y (PDF points up) and uses the same colors as the canvas', () => {
    const { page, calls } = recorder()
    drawTemplateOnPdfPage(page, A4, 'lined', '#ffffff', 20)
    const first = buildPattern('lined', A4, 20).lines[0]!
    const drawn = calls.lines[0] as {
      start: { y: number }
      thickness: number
      color: { red: number; green: number; blue: number }
    }
    expect(drawn.start.y).toBeCloseTo(A4[1] - first.y1, 6)
    expect(drawn.thickness).toBe(first.width)
    const expected = patternColor('#ffffff', first.strength)
    expect(Math.round(drawn.color.red * 255)).toBe(parseInt(expected.slice(1, 3), 16))
    expect(Math.round(drawn.color.blue * 255)).toBe(parseInt(expected.slice(5, 7), 16))
  })

  it('paints the whole page with the paper color first', () => {
    const { page, calls } = recorder()
    drawTemplateOnPdfPage(page, [300, 200], 'plain', '#23272f')
    expect(calls.rects[0]).toMatchObject({ x: 0, y: 0, width: 300, height: 200 })
    expect(calls.lines).toHaveLength(0)
  })

  it('writes a valid PDF page for every template, sized like the page', async () => {
    const pdf = await PDFDocument.create()
    for (const template of PAGE_TEMPLATES) {
      const page = pdf.addPage([400, 300])
      drawTemplateOnPdfPage(page, [400, 300], template, '#ffffff', 20)
    }
    const reloaded = await PDFDocument.load(await pdf.save())
    expect(reloaded.getPageCount()).toBe(PAGE_TEMPLATES.length)
    expect(reloaded.getPage(0).getSize()).toEqual({ width: 400, height: 300 })
  })
})
