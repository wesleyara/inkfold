export interface Debounced {
  /** (Re)starts the wait; `fn` runs once the calls stop for `delay` ms. */
  schedule(): void
  /** Drops a pending run. */
  cancel(): void
  /** Runs a pending call now. Resolves when it finishes; does nothing if none is pending. */
  flush(): Promise<void>
  readonly pending: boolean
}

/** Trailing-edge debounce for an async task, with explicit flush and cancel. */
export function createDebounced(fn: () => unknown, delay: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    schedule() {
      cancel()
      timer = setTimeout(() => {
        timer = null
        void fn()
      }, delay)
    },
    cancel,
    async flush() {
      if (timer === null) return
      cancel()
      await fn()
    },
    get pending() {
      return timer !== null
    },
  }
}
