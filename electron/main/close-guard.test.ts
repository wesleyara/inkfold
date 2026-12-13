import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOSE_TIMEOUT_MS, createCloseGuard } from './close-guard'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const deps = { ask: vi.fn(), close: vi.fn(), cancel: vi.fn() }
  return { ...deps, guard: createCloseGuard(deps) }
}

describe('close guard', () => {
  it('asks the renderer and closes when it agrees', () => {
    const { guard, ask, close } = setup()
    guard.request()
    expect(ask).toHaveBeenCalledWith(1)
    expect(close).not.toHaveBeenCalled()
    guard.reply(1, 'close')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes anyway when the renderer never answers', () => {
    const { guard, close } = setup()
    guard.request()
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS - 1)
    expect(close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('does not time out once the renderer acknowledged', () => {
    const { guard, close } = setup()
    guard.request()
    guard.reply(1, 'wait')
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS * 100)
    expect(close).not.toHaveBeenCalled()
    guard.reply(1, 'close')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('stays open on cancel and asks again next time', () => {
    const { guard, ask, close, cancel } = setup()
    guard.request()
    guard.reply(1, 'wait')
    guard.reply(1, 'cancel')
    expect(cancel).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS)
    expect(close).not.toHaveBeenCalled()
    guard.request()
    expect(ask).toHaveBeenLastCalledWith(2)
  })

  it('ignores answers to an older request', () => {
    const { guard, close } = setup()
    guard.request()
    guard.reply(1, 'cancel')
    guard.request()
    guard.reply(1, 'close')
    expect(close).not.toHaveBeenCalled()
  })

  it('does not postpone the deadline when closing is asked again', () => {
    const { guard, close } = setup()
    guard.request()
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS - 1)
    guard.request()
    vi.advanceTimersByTime(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('gets out of a renderer that hung after acknowledging', () => {
    const { guard, ask, close } = setup()
    guard.request()
    guard.reply(1, 'wait')
    guard.request()
    expect(ask).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('forgets the request when disposed', () => {
    const { guard, close } = setup()
    guard.request()
    guard.dispose()
    vi.advanceTimersByTime(CLOSE_TIMEOUT_MS)
    expect(close).not.toHaveBeenCalled()
  })
})
