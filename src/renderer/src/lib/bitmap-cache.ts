/**
 * Least-recently-used cache of rendered page bitmaps, bounded by total pixel count. A page can be
 * cached at several widths; `best` returns the sharpest one available, so the viewer can show a
 * stretched copy while a sharper one renders.
 */

export interface Bitmap {
  width: number
  height: number
}

export class BitmapCache<T extends Bitmap = Bitmap> {
  /** Insertion order is the recency order: the first entry is the least recently used. */
  private readonly entries = new Map<string, { key: string; bitmap: T }>()
  private pixels = 0

  constructor(readonly maxPixels: number) {}

  private static id(key: string, width: number): string {
    return `${key}@${width}`
  }

  get size(): number {
    return this.entries.size
  }

  get totalPixels(): number {
    return this.pixels
  }

  /** The bitmap of `key` rendered at `width`, marked as recently used. */
  get(key: string, width: number): T | undefined {
    const id = BitmapCache.id(key, width)
    const entry = this.entries.get(id)
    if (!entry) return undefined
    this.entries.delete(id)
    this.entries.set(id, entry)
    return entry.bitmap
  }

  /** The widest cached bitmap of `key`, if any (not marked as used). */
  best(key: string): T | undefined {
    let found: T | undefined
    for (const entry of this.entries.values()) {
      if (entry.key === key && (!found || entry.bitmap.width > found.width)) found = entry.bitmap
    }
    return found
  }

  set(key: string, bitmap: T): void {
    const id = BitmapCache.id(key, bitmap.width)
    const old = this.entries.get(id)
    if (old) {
      this.pixels -= old.bitmap.width * old.bitmap.height
      this.entries.delete(id)
    }
    this.entries.set(id, { key, bitmap })
    this.pixels += bitmap.width * bitmap.height
    this.evict()
  }

  clear(): void {
    this.entries.clear()
    this.pixels = 0
  }

  private evict(): void {
    // Always keep the newest entry, even when it alone is over budget.
    for (const [id, entry] of this.entries) {
      if (this.pixels <= this.maxPixels || this.entries.size <= 1) break
      this.entries.delete(id)
      this.pixels -= entry.bitmap.width * entry.bitmap.height
    }
  }
}
