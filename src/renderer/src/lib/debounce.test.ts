import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDebounced } from './debounce'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createDebounced', () => {
  it('runs once after the calls stop', () => {
    const fn = vi.fn()
    const d = createDebounced(fn, 100)
    d.schedule()
    vi.advanceTimersByTime(60)
    d.schedule()
    vi.advanceTimersByTime(60)
    expect(fn).not.toHaveBeenCalled()
    expect(d.pending).toBe(true)
    vi.advanceTimersByTime(40)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(d.pending).toBe(false)
  })

  it('cancels a pending run', () => {
    const fn = vi.fn()
    const d = createDebounced(fn, 100)
    d.schedule()
    d.cancel()
    vi.advanceTimersByTime(200)
    expect(fn).not.toHaveBeenCalled()
  })

  it('flushes a pending run immediately and only once', async () => {
    const fn = vi.fn()
    const d = createDebounced(fn, 100)
    await d.flush()
    expect(fn).not.toHaveBeenCalled()
    d.schedule()
    await d.flush()
    vi.advanceTimersByTime(200)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
