/** Opens the notebooks the system asks for (double click on a `.inkfold` file). */

import { onMounted, onScopeDispose } from 'vue'
import { useNotebookStore } from '@/stores/notebook'

export function useOpenRequests(): void {
  const notebook = useNotebookStore()

  async function openRequested(): Promise<void> {
    const path = await window.api?.takeOpenRequest()
    // Reopening the notebook already on screen would only lose its undo history.
    if (!path || path === notebook.path) return
    // Keeps the open notebook's unsaved changes, as the Open command does.
    await notebook.open(path)
  }

  // Missing when the renderer runs in a plain browser (design system catalog).
  const unsubscribe = window.api?.onOpenRequested(() => void openRequested())
  // The app may have been started with a file, before the renderer could listen.
  onMounted(() => void openRequested())
  onScopeDispose(() => unsubscribe?.())
}
