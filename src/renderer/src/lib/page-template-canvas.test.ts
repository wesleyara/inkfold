import { describe, expect, it } from 'vitest'
import { buildPattern, PAGE_PRESETS, PAGE_TEMPLATES, patternColor } from '@shared/page-template'
import { drawPageTemplate, type TemplateContext } from './page-template-canvas'

const A4 = [...PAGE_PRESETS.a4] as [number, number]

function fakeContext() {
  const log: string[] = []
  const ctx: TemplateContext = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    fillRect: (...a) => log.push(`rect ${a.join(',')} ${String(ctx.fillStyle)}`),
    beginPath: () => {},
    moveTo: (x, y) => log.push(`move ${x},${y} ${String(ctx.strokeStyle)} ${ctx.lineWidth}`),
    lineTo: () => log.push('line'),
    stroke: () => log.push('stroke'),
    arc: () => log.push('arc'),
    fill: () => log.push('fill'),
  }
  return { ctx, log }
}

describe('drawPageTemplate', () => {
  it.each(PAGE_TEMPLATES)('draws the geometry of %s', (template) => {
    const { ctx, log } = fakeContext()
    drawPageTemplate(ctx, A4, 1, template, '#ffffff', 20)
    const pattern = buildPattern(template, A4, 20)
    expect(log.filter((l) => l === 'stroke')).toHaveLength(pattern.lines.length)
    expect(log.filter((l) => l === 'arc')).toHaveLength(pattern.dots.length)
  })

  it('fills the paper first and scales everything by the pixel ratio', () => {
    const { ctx, log } = fakeContext()
    drawPageTemplate(ctx, [100, 200], 2, 'lined', '#fff8e1', 20)
    expect(log[0]).toBe('rect 0,0,200,400 #fff8e1')
    const first = buildPattern('lined', [100, 200], 20).lines[0]!
    expect(log[1]).toBe(
      `move 0,${first.y1 * 2} ${patternColor('#fff8e1', first.strength)} ${first.width * 2}`,
    )
  })
})
