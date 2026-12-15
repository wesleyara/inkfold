/**
 * Small pictures of Markdown blocks for the thumbnail strip. A block is DOM (md-editor-v3), far too
 * heavy to mount per thumbnail, so each one is rasterized once, off screen, and drawn on a canvas.
 * Pictures are cached by what shows (text, size, font size, kind, border), so editing a block
 * renders a new one and an unchanged block is never drawn twice. Renders run one at a time.
 */

import type { MarkdownObject } from '@shared/notebook'
import { BitmapCache } from '../bitmap-cache'

/** Pixels per point of a block picture: sharp enough for a thumbnail, small in memory. */
export const BLOCK_THUMB_SCALE = 1
/** Pixels all cached block pictures may hold together. */
const MAX_PIXELS = 12_000_000

/** Everything that changes how a block looks, as one string. */
export function blockKey(block: MarkdownObject): string {
  return [
    block.kind,
    block.border === false ? 'plain' : 'card',
    block.width,
    block.height,
    block.fontSize,
    block.markdown,
  ].join('|')
}

/** Blocks a thumbnail shows: empty ones are blank on the page too. */
export function drawableBlocks(blocks: readonly MarkdownObject[]): MarkdownObject[] {
  return blocks.filter((block) => block.markdown.trim() !== '')
}

export type BlockRender = (block: MarkdownObject) => Promise<HTMLCanvasElement | null>

export class BlockBitmaps {
  private readonly cache = new BitmapCache<HTMLCanvasElement>(MAX_PIXELS)
  private readonly pending = new Map<string, Promise<HTMLCanvasElement | null>>()
  /** Blocks that could not be drawn: not retried until their text or size changes. */
  private readonly failed = new Set<string>()
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly renderBlock: BlockRender) {}

  /** The picture of `block` if it is ready. */
  get(block: MarkdownObject): HTMLCanvasElement | undefined {
    return this.cache.best(blockKey(block))
  }

  /** Renders the picture of `block` (once, however many ask) and resolves with it. */
  request(block: MarkdownObject): Promise<HTMLCanvasElement | null> {
    const key = blockKey(block)
    const ready = this.cache.best(key)
    if (ready) return Promise.resolve(ready)
    if (this.failed.has(key)) return Promise.resolve(null)
    const running = this.pending.get(key)
    if (running) return running
    const job = this.tail.then(async () => {
      try {
        const canvas = await this.renderBlock(block)
        if (canvas) this.cache.set(key, canvas)
        else this.failed.add(key)
        return canvas
      } catch (error) {
        console.warn('Could not draw a Markdown block for a thumbnail', error)
        this.failed.add(key)
        return null
      } finally {
        this.pending.delete(key)
      }
    })
    this.tail = job
    this.pending.set(key, job)
    return job
  }
}
