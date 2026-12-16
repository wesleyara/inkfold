/**
 * The search in the text of the open notebook's PDF pages: the query, the text read so far and the
 * matches, in notebook order. `SearchBar.vue` reads the pages; `SearchLayer.vue` draws the matches.
 */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { PdfPage } from '@shared/notebook'
import {
  buildIndex,
  findMatches,
  matchRects,
  normalizeQuery,
  type SearchIndex,
  type TextMatch,
  type TextRect,
  type TextRun,
} from '@shared/text-search'
import { useNotebookStore } from './notebook'
import { useViewerStore } from './viewer'

export interface SearchResult {
  pageId: string
  pageIndex: number
  /** Which of the page's matches this is. */
  nth: number
  rects: () => TextRect[]
}

type Match = () => TextRect[]

interface PageEntry {
  runs: TextRun[]
  index: SearchIndex
}

export const useSearchStore = defineStore('search', () => {
  const notebook = useNotebookStore()
  const viewer = useViewerStore()

  const open = ref(false)
  /** Bumped to focus the field, also when the bar is already open. */
  const focusRequest = ref(0)
  const query = ref('')
  /** Text of the source pages read so far. */
  const texts = shallowRef(new Map<string, PageEntry>())
  const active = shallowRef<{ pageId: string; nth: number } | null>(null)
  const needle = computed(() => normalizeQuery(query.value))

  function textKey(page: PdfPage): string | null {
    const source = notebook.board?.sources.find((s) => s.id === page.source)
    return source ? `${source.hash}:${page.sourcePage}` : null
  }

  /** Each source page's matches for the current query. */
  const cache = computed(() => {
    void needle.value
    return new Map<string, Match[]>()
  })

  /** Boxes are worked out only when a match is drawn: a short query matches thousands of times. */
  function lazyMatch(entry: PageEntry, match: TextMatch): Match {
    let rects: TextRect[] | null = null
    return () => (rects ??= matchRects(entry.runs, entry.index, match))
  }

  function matchesOf(key: string): Match[] {
    let found = cache.value.get(key)
    if (found) return found
    const entry = texts.value.get(key)
    // Not read yet: nothing to remember.
    if (!entry) return []
    found = findMatches(entry.index, needle.value).map((m) => lazyMatch(entry, m))
    cache.value.set(key, found)
    return found
  }

  const results = computed<SearchResult[]>(() => {
    if (!open.value || !needle.value) return []
    return (notebook.board?.pages ?? []).flatMap((page, pageIndex) => {
      if (page.type !== 'pdf') return []
      const key = textKey(page)
      if (!key) return []
      return matchesOf(key).map((rects, nth) => ({ pageId: page.id, pageIndex, nth, rects }))
    })
  })

  const activeIndex = computed(() =>
    results.value.findIndex(
      (r) => r.pageId === active.value?.pageId && r.nth === active.value?.nth,
    ),
  )

  function add(key: string, runs: TextRun[]): void {
    texts.value = new Map(texts.value).set(key, { runs, index: buildIndex(runs) })
  }

  /** Makes a result the current one and brings it into view. */
  function select(index: number): void {
    const result = results.value[index]
    if (!result) return
    active.value = { pageId: result.pageId, nth: result.nth }
    const rect = result.rects()[0]
    if (rect) viewer.reveal(result.pageIndex, rect)
  }

  /** The first result from the current page on, else the first of all. */
  function selectNearest(): void {
    const from = results.value.findIndex((r) => r.pageIndex >= notebook.currentPageIndex)
    select(Math.max(from, 0))
  }

  function step(delta: 1 | -1): void {
    const count = results.value.length
    if (!count) return
    if (activeIndex.value < 0) selectNearest()
    else select((activeIndex.value + delta + count) % count)
  }

  function setQuery(value: string): void {
    if (value === query.value) return
    query.value = value
    active.value = null
  }

  function show(): void {
    open.value = true
    focusRequest.value += 1
  }

  function close(): void {
    open.value = false
    active.value = null
  }

  function reset(): void {
    close()
    query.value = ''
    texts.value = new Map()
  }

  return {
    open,
    focusRequest,
    query,
    needle,
    texts,
    results,
    active,
    activeIndex,
    textKey,
    add,
    select,
    selectNearest,
    step,
    setQuery,
    show,
    close,
    reset,
  }
})
