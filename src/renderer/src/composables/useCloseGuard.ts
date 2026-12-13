/**
 * Renderer side of closing the window: writes pending changes first, and asks what to do with
 * changes that cannot be saved silently (a never-saved notebook, or a failed save).
 */

import { onScopeDispose, ref } from 'vue'
import type { CloseReply } from '@shared/ipc'
import { useNotebookStore } from '@/stores/notebook'

export function useCloseGuard() {
  const notebook = useNotebookStore()
  /** The unsaved changes dialog is open. */
  const prompting = ref(false)
  /** A save started from the dialog is running. */
  const saving = ref(false)
  /** The request being handled, or `null`. */
  let current: number | null = null

  function finish(reply: CloseReply): void {
    if (current === null) return
    const requestId = current
    current = null
    prompting.value = false
    void window.api.replyClose(requestId, reply)
  }

  async function onRequest(requestId: number): Promise<void> {
    // Acknowledged first, so the main process knows the renderer is not hung.
    await window.api.replyClose(requestId, 'wait')
    // Asked again while saving or showing the dialog: acknowledging was enough.
    if (current !== null) return
    current = requestId
    const saved = await notebook.flush().catch(() => false)
    if (saved) finish('close')
    else prompting.value = true
  }

  /** Saves from the dialog. Cancelling the file picker, or a failure, keeps the dialog open. */
  async function save(defaultName: string): Promise<void> {
    if (saving.value) return
    saving.value = true
    try {
      if ((await notebook.save({ defaultName })) && (await notebook.flush())) finish('close')
    } finally {
      saving.value = false
    }
  }

  function discard(): void {
    notebook.discardPending()
    finish('close')
  }

  function cancel(): void {
    // A running save ends in `close`, so it cannot be cancelled halfway.
    if (!saving.value) finish('cancel')
  }

  // Missing when the renderer runs in a plain browser (design system catalog).
  const unsubscribe = window.api?.onBeforeClose((requestId) => void onRequest(requestId))
  onScopeDispose(() => unsubscribe?.())

  return { prompting, saving, save, discard, cancel }
}
