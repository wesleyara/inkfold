/**
 * Decides when a closing window may really close.
 *
 * The renderer is asked first and must acknowledge in time (`wait`), so a hung renderer never
 * keeps the window open. After the acknowledgement there is no limit: a large save or a question
 * to the user must not be cut off. Closing again while waiting asks again, which also gets out of
 * a renderer that hung after acknowledging.
 */

import type { CloseReply } from '@shared/ipc'

/** How long the renderer has to acknowledge a close request. */
export const CLOSE_TIMEOUT_MS = 5000

export interface CloseGuardDeps {
  /** Sends the request to the renderer. */
  ask: (requestId: number) => void
  /** Closes the window for good. */
  close: () => void
  /** The user kept the window open. */
  cancel: () => void
  timeoutMs?: number
}

export interface CloseGuard {
  request(): void
  reply(requestId: number, reply: CloseReply): void
  dispose(): void
}

export function createCloseGuard(deps: CloseGuardDeps): CloseGuard {
  let lastId = 0
  /** Request waiting for an answer, or `null`. */
  let pending: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const stopTimer = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const settle = (): void => {
    stopTimer()
    pending = null
  }

  return {
    request() {
      pending ??= ++lastId
      // A timer already running keeps its deadline: asking again must not postpone it.
      timer ??= setTimeout(() => {
        settle()
        deps.close()
      }, deps.timeoutMs ?? CLOSE_TIMEOUT_MS)
      deps.ask(pending)
    },
    reply(requestId, reply) {
      if (requestId !== pending) return
      if (reply === 'wait') return stopTimer()
      settle()
      if (reply === 'close') deps.close()
      else deps.cancel()
    },
    dispose: settle,
  }
}
