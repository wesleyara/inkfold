import { describe, expect, it } from 'vitest'
import { BitmapCache } from './bitmap-cache'

const bitmap = (width: number, height = width) => ({ width, height })

describe('BitmapCache', () => {
  it('returns a bitmap by key and width', () => {
    const cache = new BitmapCache(1_000_000)
    const b = bitmap(100)
    cache.set('p1', b)
    expect(cache.get('p1', 100)).toBe(b)
    expect(cache.get('p1', 200)).toBeUndefined()
    expect(cache.totalPixels).toBe(10_000)
  })

  it('evicts the least recently used bitmaps past the pixel budget', () => {
    const cache = new BitmapCache(25_000)
    cache.set('a', bitmap(100))
    cache.set('b', bitmap(100))
    cache.get('a', 100) // a is now the most recent
    cache.set('c', bitmap(100))
    expect(cache.get('b', 100)).toBeUndefined()
    expect(cache.get('a', 100)).toBeDefined()
    expect(cache.get('c', 100)).toBeDefined()
    expect(cache.totalPixels).toBeLessThanOrEqual(25_000)
  })

  it('keeps a single bitmap even when it alone is over budget', () => {
    const cache = new BitmapCache(100)
    cache.set('big', bitmap(100))
    expect(cache.size).toBe(1)
  })

  it('replaces a bitmap of the same key and width', () => {
    const cache = new BitmapCache(1_000_000)
    cache.set('a', bitmap(100))
    const newer = bitmap(100)
    cache.set('a', newer)
    expect(cache.size).toBe(1)
    expect(cache.get('a', 100)).toBe(newer)
    expect(cache.totalPixels).toBe(10_000)
  })

  it('finds the sharpest copy of a page', () => {
    const cache = new BitmapCache(1_000_000)
    cache.set('a', bitmap(100))
    cache.set('a', bitmap(300))
    cache.set('b', bitmap(500))
    expect(cache.best('a')?.width).toBe(300)
    expect(cache.best('missing')).toBeUndefined()
    cache.clear()
    expect(cache.size).toBe(0)
    expect(cache.totalPixels).toBe(0)
  })
})
