/**
 * A block's rendered preview as a PNG, for the PDF export. The preview is drawn offscreen with the
 * same components as on the page, then rasterized through an SVG `foreignObject` (an image cannot
 * load files, so the fonts and styles travel inside it). Done at a high scale so print stays sharp.
 */

import { h, render, type AppContext } from 'vue'
import type { MarkdownObject } from '@shared/notebook'
import MarkdownPreview from '@/components/MarkdownPreview.vue'
import { setupMarkdown } from './setup'

/** Pixels per point of the picture. */
const SCALE = 4
/** Longest side a canvas may have, so a huge block does not fail to allocate. */
const MAX_SIDE = 8192
/** How long a diagram may take to appear, in ms. */
const RENDER_TIMEOUT = 8000

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The page's own CSS, as text, without `@font-face` (the fonts are inlined separately). */
function pageCss(): string {
  const out: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (rule.type === CSSRule.FONT_FACE_RULE) continue
      out.push(rule.cssText.replace(/:root/g, '.md-raster'))
    }
  }
  return out.join('\n')
}

/** Waits until the preview has drawn everything, diagrams included. */
async function settled(host: HTMLElement, wantsDiagram: boolean): Promise<void> {
  const start = performance.now()
  while (performance.now() - start < RENDER_TIMEOUT) {
    const ready = host.querySelector('.md-editor-preview') !== null
    const diagram = !wantsDiagram || host.querySelector('.md-editor-mermaid svg') !== null
    if (ready && diagram) break
    await sleep(40)
  }
  await document.fonts.ready
  await sleep(120)
}

/** What a raster may be asked to do besides drawing the block at the export's scale. */
export interface RasterOptions {
  /** Pixels per point of the picture (default: the export's). */
  scale?: number
  /** Prefix of the ids the preview derives its diagram ids from, so two rasters never clash. */
  idPrefix?: string
}

/** The block drawn on a canvas, or `null` when it cannot be. */
export async function renderBlockCanvas(
  block: MarkdownObject,
  appContext: AppContext,
  options: RasterOptions = {},
): Promise<HTMLCanvasElement | null> {
  await setupMarkdown()
  const { inlineFontFaces } = await import('./fonts')
  const fonts = await inlineFontFaces()

  const host = document.createElement('div')
  host.className = 'md-raster'
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;'
  const box = document.createElement('div')
  box.className = `md-block md-block--${block.kind}${block.border === false ? ' md-block--plain' : ''}`
  box.style.cssText = `position:relative;width:${block.width}px;height:${block.height}px;font-size:${block.fontSize}px;`
  host.append(box)
  document.body.append(host)
  try {
    const vnode = h(MarkdownPreview, {
      id: `${options.idPrefix ?? 'raster'}-${block.id}`,
      markdown: block.markdown,
    })
    vnode.appContext = appContext
    render(vnode, box)
    await settled(host, /```\s*mermaid/.test(block.markdown))

    const scale = Math.min(options.scale ?? SCALE, MAX_SIDE / Math.max(block.width, block.height))
    const width = Math.ceil(block.width * scale)
    const height = Math.ceil(block.height * scale)
    const markup = new XMLSerializer().serializeToString(box)
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" class="md-raster" style="width:${block.width}px;height:${block.height}px;transform:scale(${scale});transform-origin:0 0">` +
      `<style><![CDATA[${fonts}\n${pageCss()}]]></style>${markup}</div></foreignObject></svg>`
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const problem = parsed.querySelector('parsererror')
    if (problem)
      throw new Error(`The block is not valid XML: ${problem.textContent?.slice(0, 200)}`)
    const image = new Image()
    image.decoding = 'sync'
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The block could not be drawn'))
    })
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await loaded

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
    return canvas
  } finally {
    render(null, box)
    host.remove()
  }
}

/** The block as PNG bytes, or `null` when it cannot be drawn. */
export async function renderBlockPng(
  block: MarkdownObject,
  appContext: AppContext,
): Promise<Uint8Array | null> {
  const canvas = await renderBlockCanvas(block, appContext)
  if (!canvas) return null
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}
