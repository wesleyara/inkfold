/**
 * What the page viewer and the thumbnail strip share for the open notebook: one page renderer
 * (PDF documents and bitmap cache), the displayed size of every page and the strokes of each page.
 *
 * `provideViewerContext` is called by the notebook screen; its children `useViewerContext`.
 */

import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  shallowRef,
  watch,
  type ComputedRef,
  type InjectionKey,
} from 'vue'
import {
  isCrop,
  isImage,
  isMarkdown,
  isMark,
  isStroke,
  type PlacedObject,
  type MarkdownObject,
  type MarkObject,
  type NotebookPage,
  type StrokeObject,
} from '@shared/notebook'
import { PAGE_PRESETS, type PageSize } from '@shared/page-template'
import { rotatedSize } from '@/lib/page-canvas'
import { PageRenderer } from '@/lib/page-renderer'
import { useNotebookStore } from '@/stores/notebook'

export interface ViewerContext {
  renderer: PageRenderer
  /** Displayed size in points (rotation applied) of each page, in board order. */
  sizes: ComputedRef<PageSize[]>
  /** Strokes of each page, by page id. */
  strokesByPage: ComputedRef<Map<string, StrokeObject[]>>
  /** Shapes and text boxes of each page, by page id. */
  marksByPage: ComputedRef<Map<string, MarkObject[]>>
  /** Cropped regions of each page, by page id. */
  cropsByPage: ComputedRef<Map<string, PlacedObject[]>>
  /** Markdown blocks of each page, by page id. */
  markdownByPage: ComputedRef<Map<string, MarkdownObject[]>>
}

const KEY: InjectionKey<ViewerContext> = Symbol('viewer-context')

/**
 * Displayed sizes of `pages`. A PDF page whose size is not known yet borrows the size of the
 * closest known page before it (or A4), so the layout is close to right until it loads.
 */
export function displayedSizes(
  pages: readonly NotebookPage[],
  baseSize: (page: NotebookPage) => PageSize | null,
): PageSize[] {
  let fallback: PageSize = [...PAGE_PRESETS.a4]
  return pages.map((page) => {
    const base = baseSize(page)
    if (base) fallback = base
    return rotatedSize(base ?? fallback, page.rotation)
  })
}

export function provideViewerContext(): ViewerContext {
  const notebook = useNotebookStore()
  const renderer = new PageRenderer((page) => {
    const source = notebook.board?.sources.find((s) => s.id === page.source)
    const bytes = source ? notebook.sources[source.hash] : undefined
    return source && bytes ? { hash: source.hash, bytes } : null
  })

  /** Bumped when page sizes arrive, batched so a 200 page PDF re-lays out a few times, not 200. */
  const sizeVersion = shallowRef(0)
  let bumpQueued = false
  const bump = (): void => {
    if (bumpQueued) return
    bumpQueued = true
    setTimeout(() => {
      bumpQueued = false
      sizeVersion.value += 1
    }, 16)
  }

  const pages = computed(() => notebook.board?.pages ?? [])

  watch(
    pages,
    (list) => {
      for (const page of list) {
        if (page.type === 'pdf' && !renderer.baseSize(page)) {
          void renderer.loadBaseSize(page).then((size) => size && bump())
        }
      }
    },
    { immediate: true, deep: true },
  )

  const sizes = computed(() => {
    void sizeVersion.value
    return displayedSizes(pages.value, (page) => renderer.baseSize(page))
  })

  /** A page whose strokes did not change keeps its list, so only edited pages redraw. */
  const strokesByPage = computed<Map<string, StrokeObject[]>>((previous) => {
    const map = new Map<string, StrokeObject[]>()
    for (const object of notebook.board?.objects ?? []) {
      if (!isStroke(object)) continue
      const list = map.get(object.page)
      if (list) list.push(object)
      else map.set(object.page, [object])
    }
    for (const [page, list] of map) {
      const old = previous?.get(page)
      if (old && old.length === list.length && old.every((s, i) => s === list[i])) {
        map.set(page, old)
      }
    }
    return map
  })

  const marksByPage = computed<Map<string, MarkObject[]>>((previous) => {
    const map = new Map<string, MarkObject[]>()
    for (const object of notebook.board?.objects ?? []) {
      if (!isMark(object)) continue
      const list = map.get(object.page)
      if (list) list.push(object)
      else map.set(object.page, [object])
    }
    for (const [page, list] of map) {
      const old = previous?.get(page)
      if (old && old.length === list.length && old.every((s, i) => s === list[i])) {
        map.set(page, old)
      }
    }
    return map
  })

  const cropsByPage = computed<Map<string, PlacedObject[]>>((previous) => {
    const map = new Map<string, PlacedObject[]>()
    for (const object of notebook.board?.objects ?? []) {
      if (!isCrop(object) && !isImage(object)) continue
      const list = map.get(object.page)
      if (list) list.push(object)
      else map.set(object.page, [object])
    }
    for (const [page, list] of map) {
      const old = previous?.get(page)
      if (old && old.length === list.length && old.every((s, i) => s === list[i])) {
        map.set(page, old)
      }
    }
    return map
  })

  const markdownByPage = computed<Map<string, MarkdownObject[]>>((previous) => {
    const map = new Map<string, MarkdownObject[]>()
    for (const object of notebook.board?.objects ?? []) {
      if (!isMarkdown(object)) continue
      const list = map.get(object.page)
      if (list) list.push(object)
      else map.set(object.page, [object])
    }
    for (const [page, list] of map) {
      const old = previous?.get(page)
      if (old && old.length === list.length && old.every((s, i) => s === list[i])) {
        map.set(page, old)
      }
    }
    return map
  })

  const context: ViewerContext = {
    renderer,
    sizes,
    strokesByPage,
    marksByPage,
    cropsByPage,
    markdownByPage,
  }
  provide(KEY, context)
  onBeforeUnmount(() => void renderer.destroy())
  return context
}

export function useViewerContext(): ViewerContext {
  const context = inject(KEY)
  if (!context) throw new Error('useViewerContext needs provideViewerContext in a parent')
  return context
}
