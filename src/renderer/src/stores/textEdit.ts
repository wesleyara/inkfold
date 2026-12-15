/**
 * The text box being typed: a draft that lives here (not in the page component, which unmounts
 * when it scrolls away) until it is committed to the notebook as one undo step.
 */

import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import type { TextObject } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'

export interface TextDraft {
  /** The text box being edited, or `null` for a new one. */
  id: string | null
  page: string
  x: number
  y: number
  width: number
  text: string
  font: TextObject['font']
  size: number
  color: string
}

export const useTextEditStore = defineStore('textEdit', () => {
  const notebook = useNotebookStore()
  const selection = useSelectionStore()
  const ink = useInkStore()
  const draft = shallowRef<TextDraft | null>(null)

  /** Starts editing; whatever was being edited is committed first. */
  function begin(next: TextDraft): void {
    commit()
    selection.clear()
    draft.value = next
  }

  function update(patch: Partial<TextDraft>): void {
    if (draft.value) draft.value = { ...draft.value, ...patch }
  }

  /** Saves the draft: new text is added, edited text replaced, and a box left empty is dropped. */
  function commit(): void {
    const done = draft.value
    draft.value = null
    if (!done) return
    const existing = done.id
      ? notebook.board?.objects.find((o): o is TextObject => o.id === done.id && o.type === 'text')
      : undefined
    if (done.id && !existing) return
    if (done.text.trim() === '') {
      if (done.id) notebook.editStrokes('Delete text', new Map([[done.id, []]]))
      return
    }
    const text: TextObject = {
      id: done.id ?? crypto.randomUUID(),
      type: 'text',
      page: done.page,
      x: done.x,
      y: done.y,
      width: done.width,
      text: done.text,
      font: done.font,
      size: done.size,
      color: done.color,
    }
    if (existing) {
      if (JSON.stringify(existing) === JSON.stringify(text)) return
      notebook.editStrokes('Edit text', new Map([[text.id, [text]]]))
    } else {
      notebook.addStrokes('Add text', [text])
    }
    // Selected, so the toolbar's font, size and color act on it (the tool just changed to
    // something else leaves nothing selected).
    if (ink.tool === 'text' || ink.tool === 'lasso' || ink.tool === 'move')
      selection.select(text.page, [text.id])
  }

  function cancel(): void {
    draft.value = null
  }

  watch(
    () => ink.tool,
    () => commit(),
    { flush: 'sync' },
  )
  watch(
    () => notebook.id,
    () => cancel(),
    { flush: 'sync' },
  )

  return { draft, begin, update, commit, cancel }
})
