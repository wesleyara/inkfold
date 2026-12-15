/** Largest data URL the recent list keeps for a notebook image (they are meant to be a few KB). */
export const MAX_THUMBNAIL_LENGTH = 256 * 1024

/**
 * Picks the first of `candidates` (best quality first) that fits in `MAX_THUMBNAIL_LENGTH`, or the
 * last one if none does. Lazy, so a smaller encoding is only made when the bigger one is too big.
 */
export function firstThumbnailThatFits(candidates: Array<() => string>): string | null {
  let last: string | null = null
  for (const make of candidates) {
    last = make()
    if (last.length <= MAX_THUMBNAIL_LENGTH) return last
  }
  return last
}
