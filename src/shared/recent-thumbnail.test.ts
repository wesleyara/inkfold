import { describe, expect, it } from 'vitest'
import { MAX_THUMBNAIL_LENGTH, firstThumbnailThatFits } from './recent-thumbnail'

describe('firstThumbnailThatFits', () => {
  it('keeps the first candidate when it fits, without making the others', () => {
    let made = 0
    const result = firstThumbnailThatFits([
      () => 'small',
      () => {
        made += 1
        return 'other'
      },
    ])
    expect(result).toBe('small')
    expect(made).toBe(0)
  })

  it('falls back to a smaller candidate when the first is too big', () => {
    const big = 'x'.repeat(MAX_THUMBNAIL_LENGTH + 1)
    expect(firstThumbnailThatFits([() => big, () => 'ok'])).toBe('ok')
  })

  it('returns the last candidate when none fits', () => {
    const big = 'y'.repeat(MAX_THUMBNAIL_LENGTH + 5)
    expect(firstThumbnailThatFits([() => 'x'.repeat(MAX_THUMBNAIL_LENGTH + 1), () => big])).toBe(
      big,
    )
  })
})
