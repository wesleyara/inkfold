/**
 * The Markdown block being typed: a draft that lives here (not in the page component, which
 * unmounts when it scrolls away) until it is committed to the notebook as one undo step.
 */

import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { newMarkdown } from '@shared/markdown-block'
import type { MarkdownObject } from '@shared/notebook'
import { formulaBlockSize } from '@/lib/math-svg'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'
import { useSelectionStore } from './selection'

export interface MarkdownDraft {
  /** The block being edited, or `null` for a new one. */
  id: string | null
  page: string
  kind: MarkdownObject['kind']
  x: number
  y: number
  width: number
  height: number
  markdown: string
  fontSize: number
  border?: boolean
}

/** Size of the box a new formula starts in, in points. */
const FORMULA_START = { width: 180, height: 64 }

export const useMarkdownEditStore = defineStore('markdownEdit', () => {
  const notebook = useNotebookStore()
  const selection = useSelectionStore()
  const ink = useInkStore()
  const draft = shallowRef<MarkdownDraft | null>(null)

  /** Starts editing; whatever was being edited is committed first. */
  function begin(next: MarkdownDraft): void {
    commit()
    selection.clear()
    draft.value = next
  }

  function edit(block: MarkdownObject): void {
    const { id, page, kind, x, y, width, height, markdown, fontSize, border } = block
    begin({ id, page, kind, x, y, width, height, markdown, fontSize, border })
  }

  function update(patch: Partial<MarkdownDraft>): void {
    if (draft.value) draft.value = { ...draft.value, ...patch }
  }

  /** A new block in `box` of `page`; it opens for typing. */
  function create(
    page: string,
    kind: MarkdownObject['kind'],
    box: { x: number; y: number; width: number; height: number },
    markdown = '',
  ): void {
    const { id: _id, type: _type, ...rest } = newMarkdown('', page, kind, box, markdown)
    void _id
    void _type
    begin({ id: null, ...rest })
  }

  /** The quick "Formula" insertion: a block with `$$ $$` in the middle of the current page. */
  async function insertFormula(): Promise<void> {
    const page = notebook.board?.pages[notebook.currentPageIndex]
    if (!page || !notebook.writableLayer(page.id)) return
    const size = await notebook.pageSize(page)
    if (!size) return
    const { width, height } = FORMULA_START
    create(
      page.id,
      'formula',
      { x: (size[0] - width) / 2, y: (size[1] - height) / 2, width, height },
      '$$\n\n$$',
    )
  }

  /** Saves the draft: a new block is added, an edited one replaced, an empty one dropped. */
  function commit(): void {
    const done = draft.value
    draft.value = null
    if (!done) return
    const existing = done.id
      ? notebook.board?.objects.find(
          (o): o is MarkdownObject => o.id === done.id && o.type === 'markdown',
        )
      : undefined
    if (done.id && !existing) return
    const blank = done.markdown.trim() === '' || /^\$\$\s*\$\$$/.test(done.markdown.trim())
    if (blank) {
      if (done.id && done.kind !== 'page') {
        notebook.editStrokes('Delete Markdown', new Map([[done.id, []]]))
      } else if (done.id && existing && existing.markdown !== '') {
        // A Markdown page keeps its block: emptied, it stays as an empty page.
        notebook.editStrokes('Edit Markdown', new Map([[done.id, [{ ...existing, markdown: '' }]]]))
      }
      return
    }
    const block: MarkdownObject = {
      id: done.id ?? crypto.randomUUID(),
      type: 'markdown',
      page: done.page,
      kind: done.kind,
      x: done.x,
      y: done.y,
      width: done.width,
      height: done.height,
      markdown: done.markdown,
      fontSize: done.fontSize,
      ...(done.border === false ? { border: false } : {}),
    }
    const save = (value: MarkdownObject): void => {
      if (existing) {
        if (JSON.stringify(existing) === JSON.stringify(value)) return
        notebook.editStrokes('Edit Markdown', new Map([[value.id, [value]]]))
      } else {
        notebook.addStrokes('Add Markdown', [value])
      }
      if (ink.tool === 'block' || ink.tool === 'lasso' || ink.tool === 'move')
        selection.select(value.page, [value.id])
    }
    if (block.kind !== 'formula') return save(block)
    // A formula is sized to its content, which MathJax measures the way the export draws it. The
    // measuring is async: it must not write into a notebook the user switched to meanwhile.
    const notebookId = notebook.id
    void formulaBlockSize(block.markdown, block.fontSize).then((size) => {
      if (notebook.id !== notebookId) return
      save(size ? { ...block, width: size.width, height: size.height } : block)
    })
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

  return { draft, begin, edit, create, update, insertFormula, commit, cancel }
})
