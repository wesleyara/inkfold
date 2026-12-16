/**
 * Reads the outline of sources that have none recorded: notebooks saved before outlines were kept,
 * and source lists brought back by undo. It is not an edit: the file gets it on its next save.
 */

import { watch } from 'vue'
import { destroyPdf, loadPdf } from '@/lib/pdf'
import { readOutline } from '@/lib/pdf-outline'
import { useNotebookStore } from '@/stores/notebook'

export function useOutlineBackfill(): void {
  const notebook = useNotebookStore()
  const reading = new Set<string>()

  async function read(hash: string, bytes: Uint8Array): Promise<void> {
    reading.add(hash)
    try {
      const doc = await loadPdf(bytes)
      try {
        notebook.setSourceOutline(hash, await readOutline(doc))
      } finally {
        await destroyPdf(doc)
      }
    } catch (error) {
      console.warn('Could not read the outline', error)
    } finally {
      reading.delete(hash)
    }
  }

  watch(
    () => (notebook.board?.sources ?? []).filter((s) => !s.outline).map((s) => s.hash),
    (hashes) => {
      for (const hash of hashes) {
        const bytes = notebook.sources[hash]
        if (bytes && !reading.has(hash)) void read(hash, bytes)
      }
    },
    { immediate: true },
  )
}
