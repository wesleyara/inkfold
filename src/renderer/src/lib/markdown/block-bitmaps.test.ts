import { describe, expect, it, vi } from 'vitest'
import type { MarkdownObject } from '@shared/notebook'
import { BlockBitmaps, blockKey, drawableBlocks } from './block-bitmaps'

const block = (patch: Partial<MarkdownObject> = {}): MarkdownObject => ({
  id: 'b1',
  type: 'markdown',
  page: 'p1',
  kind: 'block',
  x: 10,
  y: 20,
  width: 200,
  height: 100,
  markdown: '# Title',
  fontSize: 14,
  ...patch,
})

const picture = (): HTMLCanvasElement => ({ width: 200, height: 100 }) as HTMLCanvasElement

describe('blockKey', () => {
  it('changes with what shows, not with where the block is or its id', () => {
    const base = blockKey(block())
    expect(blockKey(block({ id: 'other', x: 99, y: 1, page: 'p2' }))).toBe(base)
    for (const patch of [
      { markdown: 'text' },
      { width: 201 },
      { height: 99 },
      { fontSize: 15 },
      { kind: 'formula' as const },
      { border: false },
    ]) {
      expect(blockKey(block(patch))).not.toBe(base)
    }
  })

  it('treats a missing border like true', () => {
    expect(blockKey(block({ border: true }))).toBe(blockKey(block()))
  })
})

describe('drawableBlocks', () => {
  it('leaves out blocks with no text', () => {
    const blocks = [block(), block({ id: 'b2', markdown: '  \n ' })]
    expect(drawableBlocks(blocks).map((b) => b.id)).toEqual(['b1'])
  })
})

describe('BlockBitmaps', () => {
  it('renders once however many ask, then serves the cache', async () => {
    const render = vi.fn(async () => picture())
    const bitmaps = new BlockBitmaps(render)
    expect(bitmaps.get(block())).toBeUndefined()
    const [a, b] = await Promise.all([bitmaps.request(block()), bitmaps.request(block())])
    expect(a).toBe(b)
    expect(await bitmaps.request(block())).toBe(a)
    expect(bitmaps.get(block({ id: 'copy' }))).toBe(a)
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('renders again when the block changes', async () => {
    const render = vi.fn(async () => picture())
    const bitmaps = new BlockBitmaps(render)
    await bitmaps.request(block())
    await bitmaps.request(block({ markdown: 'edited' }))
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('renders one block at a time', async () => {
    let running = 0
    let most = 0
    const bitmaps = new BlockBitmaps(async () => {
      running++
      most = Math.max(most, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return picture()
    })
    await Promise.all(['a', 'b', 'c'].map((markdown) => bitmaps.request(block({ markdown }))))
    expect(most).toBe(1)
  })

  it('does not retry a block that failed until it changes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const render = vi
      .fn<() => Promise<HTMLCanvasElement | null>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(picture())
    const bitmaps = new BlockBitmaps(render)
    expect(await bitmaps.request(block())).toBeNull()
    expect(await bitmaps.request(block())).toBeNull()
    expect(render).toHaveBeenCalledTimes(1)
    expect(await bitmaps.request(block({ markdown: 'fixed' }))).not.toBeNull()
    warn.mockRestore()
  })

  it('keeps going after a failure in the queue', async () => {
    const render = vi
      .fn<() => Promise<HTMLCanvasElement | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(picture())
    const bitmaps = new BlockBitmaps(render)
    const [a, b] = await Promise.all([
      bitmaps.request(block({ markdown: 'x' })),
      bitmaps.request(block({ markdown: 'y' })),
    ])
    expect(a).toBeNull()
    expect(b).not.toBeNull()
  })
})
