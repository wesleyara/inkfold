/**
 * Keeps unsaved changes from being lost: shows the dialog for changes that cannot be saved
 * silently (a never-saved notebook, or a failed save), answers the window's close requests and
 * blocks reloading the page.
 */

import { onScopeDispose, ref } from 'vue'
import { useNotebookStore } from '@/stores/notebook'

export function useUnsavedGuard() {
  const notebook = useNotebookStore()
  /** The unsaved changes dialog is open. */
  const prompting = ref(false)
  /** A save started from the dialog is running. */
  const saving = ref(false)
  /** Everyone waiting for the dialog shares one answer. */
  let pending: { answer: Promise<boolean>; resolve: (leave: boolean) => void } | null = null
  /** A close request is being handled. */
  let closing = false

  function ask(): Promise<boolean> {
    if (!pending) {
      let resolve!: (leave: boolean) => void
      const answer = new Promise<boolean>((done) => (resolve = done))
      pending = { answer, resolve }
      prompting.value = true
    }
    return pending.answer
  }

  function settle(leave: boolean): void {
    const current = pending
    pending = null
    prompting.value = false
    current?.resolve(leave)
  }

  async function onCloseRequest(requestId: number): Promise<void> {
    // Acknowledged first, so the main process knows the renderer is not hung.
    await window.api.replyClose(requestId, 'wait')
    // Asked again while saving or showing the dialog: acknowledging was enough.
    if (closing) return
    closing = true
    const leave = await notebook.confirmWindowClose()
    closing = false
    await window.api.replyClose(requestId, leave ? 'close' : 'cancel')
  }

  /** Saves from the dialog. Cancelling the file picker, or a failure, keeps the dialog open. */
  async function save(defaultName: string): Promise<void> {
    if (saving.value) return
    saving.value = true
    try {
      if ((await notebook.save({ defaultName })) && (await notebook.flush())) settle(true)
    } finally {
      saving.value = false
    }
  }

  function discard(): void {
    notebook.discardPending()
    settle(true)
  }

  function cancel(): void {
    // A running save ends in leaving, so it cannot be cancelled halfway.
    if (!saving.value) settle(false)
  }

  /** Reloading would drop the board. The window's own close skips this (see close-guard.ts). */
  function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!notebook.isOpen || notebook.saveState === 'saved') return
    event.preventDefault()
    // A saved notebook is written now, so reloading again works.
    void notebook.flush()
  }

  notebook.setUnsavedPrompt(ask)
  // Missing when the renderer runs in a plain browser (design system catalog).
  const unsubscribe = window.api?.onBeforeClose((requestId) => void onCloseRequest(requestId))
  window.addEventListener('beforeunload', onBeforeUnload)
  onScopeDispose(() => {
    unsubscribe?.()
    window.removeEventListener('beforeunload', onBeforeUnload)
  })

  return { prompting, saving, save, discard, cancel }
}
