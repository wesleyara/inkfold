/**
 * The page layer commands of the panel and the shortcuts. Whatever is half made (a text being
 * typed, a curve being placed) is finished first, on the layer it was started on.
 */

import { useMarkdownEditStore } from '@/stores/markdownEdit'
import { useNotebookStore } from '@/stores/notebook'
import { useSplineDraftStore } from '@/stores/splineDraft'
import { useTextEditStore } from '@/stores/textEdit'

export function useLayerCommands() {
  const notebook = useNotebookStore()
  const textEdit = useTextEditStore()
  const markdownEdit = useMarkdownEditStore()
  const spline = useSplineDraftStore()

  /** Runs `command` after the drafts are committed. */
  function after<A extends unknown[]>(command: (...args: A) => void): (...args: A) => void {
    return (...args) => {
      textEdit.commit()
      markdownEdit.commit()
      spline.commit()
      command(...args)
    }
  }

  return {
    select: after(notebook.setActiveLayer),
    step: after(notebook.stepLayer),
    add: after(notebook.addLayer),
    rename: after(notebook.renameLayer),
    move: after(notebook.moveLayer),
    toggle: after(notebook.toggleLayer),
    remove: after(notebook.deleteLayer),
  }
}
