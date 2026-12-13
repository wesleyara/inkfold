<script setup lang="ts">
/**
 * Collapsible column of page thumbnails. Shows which page is current, jumps to a page on click
 * (or Up/Down while a thumbnail has focus) and has a "+" between pages to insert a blank page
 * there. Only the thumbnails near the visible part of the strip are mounted.
 */
import { Plus } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Tooltip } from '@/components/ui'
import { useViewerContext } from '@/composables/useViewerContext'
import { computeLayout, visibleRange } from '@/lib/viewer-layout'
import { useNotebookStore } from '@/stores/notebook'
import PageCanvas from './PageCanvas.vue'

/** Thumbnail width in CSS px. */
const THUMB_WIDTH = 112
/** Room under each thumbnail for its number and the insert button. */
const OPTIONS = { gap: 40, padding: 12 }

const { t } = useI18n()
const notebook = useNotebookStore()
const { sizes, strokesByPage } = useViewerContext()

const scroller = ref<HTMLElement | null>(null)
const view = reactive({ width: 0, height: 0, scrollTop: 0 })

const pages = computed(() => notebook.board?.pages ?? [])
const current = computed(() =>
  Math.min(Math.max(notebook.currentPageIndex, 0), Math.max(pages.value.length - 1, 0)),
)

const layout = computed(() => computeLayout(sizes.value, 1, view.width, OPTIONS, THUMB_WIDTH))

const items = computed(() => {
  const [start, end] = visibleRange(layout.value, view.scrollTop, view.height, view.height / 2)
  return layout.value.rects.slice(start, end).map((rect) => {
    const page = pages.value[rect.index]!
    return { rect, page, strokes: strokesByPage.value.get(page.id) ?? [] }
  })
})

function onScroll(): void {
  if (scroller.value) view.scrollTop = scroller.value.scrollTop
}

/** Scrolls the strip just enough to show thumbnail `index` with its number. */
function reveal(index: number): void {
  const el = scroller.value
  const rect = layout.value.rects[index]
  if (!el || !rect) return
  const top = rect.top - OPTIONS.padding
  const bottom = rect.top + rect.height + OPTIONS.gap
  if (top < el.scrollTop) el.scrollTop = top
  else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
  view.scrollTop = el.scrollTop
}

watch(current, (index) => nextTick(() => reveal(index)), { flush: 'post' })

function select(index: number): void {
  notebook.currentPageIndex = index
}

async function insertAfter(index: number): Promise<void> {
  notebook.currentPageIndex = index
  try {
    await notebook.insertBlankPage(notebook.blankPageOptions, 'after')
  } catch (error) {
    console.error('Could not add the page', error)
  }
}

async function onKeydown(event: KeyboardEvent): Promise<void> {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step === 0 || !(event.target instanceof HTMLElement)) return
  if (!event.target.matches('.thumbs__page')) return
  event.preventDefault()
  const next = Math.min(Math.max(current.value + step, 0), pages.value.length - 1)
  select(next)
  await nextTick()
  reveal(next)
  await nextTick()
  scroller.value?.querySelector<HTMLElement>(`[data-thumb-index="${next}"]`)?.focus()
}

let observer: ResizeObserver | null = null
function measure(): void {
  if (!scroller.value) return
  view.width = scroller.value.clientWidth
  view.height = scroller.value.clientHeight
}

onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  if (scroller.value) observer.observe(scroller.value)
  void nextTick(() => reveal(current.value))
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <nav class="thumbs" :aria-label="t('viewer.thumbnails')" data-testid="thumbnails">
    <div ref="scroller" class="thumbs__scroller" @scroll.passive="onScroll" @keydown="onKeydown">
      <div class="thumbs__content" :style="{ height: `${layout.height}px` }">
        <template v-for="item in items" :key="item.page.id">
          <button
            type="button"
            class="thumbs__page"
            :class="{ 'thumbs__page--current': item.rect.index === current }"
            :style="{
              transform: `translate(${item.rect.left}px, ${item.rect.top}px)`,
              width: `${item.rect.width}px`,
              height: `${item.rect.height}px`,
            }"
            :aria-label="t('viewer.pageLabel', { number: item.rect.index + 1 })"
            :aria-current="item.rect.index === current ? 'page' : undefined"
            :data-thumb-index="item.rect.index"
            data-testid="thumbnail"
            @click="select(item.rect.index)"
          >
            <PageCanvas
              :page="item.page"
              :width="item.rect.width"
              :height="item.rect.height"
              :strokes="item.strokes"
              :settle-ms="0"
            />
          </button>
          <span
            class="thumbs__number"
            :class="{ 'thumbs__number--current': item.rect.index === current }"
            :style="{ top: `${item.rect.top + item.rect.height + 4}px` }"
            aria-hidden="true"
          >
            {{ item.rect.index + 1 }}
          </span>
          <Tooltip :content="t('viewer.insertBlank')" side="right">
            <button
              type="button"
              class="thumbs__insert"
              :style="{ top: `${item.rect.top + item.rect.height + 20}px` }"
              :aria-label="t('viewer.insertBlankAfter', { number: item.rect.index + 1 })"
              data-testid="insert-blank"
              @click="insertAfter(item.rect.index)"
            >
              <Plus aria-hidden="true" />
            </button>
          </Tooltip>
        </template>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.thumbs {
  position: relative;
  flex: none;
  width: 9.5rem;
  border-right: 1px solid var(--color-border);
  background: var(--color-bg);
}

.thumbs__scroller {
  position: absolute;
  inset: 0;
  overflow-x: hidden;
  overflow-y: auto;
}

.thumbs__content {
  position: relative;
}

.thumbs__page {
  position: absolute;
  top: 0;
  left: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-page);
  cursor: pointer;
  contain: strict;
}

.thumbs__page::after {
  position: absolute;
  inset: -3px;
  border: 2px solid transparent;
  border-radius: var(--radius);
  content: '';
  pointer-events: none;
}

.thumbs__page:hover::after {
  border-color: var(--color-border-strong);
}

.thumbs__page--current::after,
.thumbs__page--current:hover::after {
  border-color: var(--color-accent);
}

.thumbs__page:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 4px;
}

.thumbs__number {
  position: absolute;
  left: 0;
  right: 0;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1;
  text-align: center;
}

.thumbs__number--current {
  color: var(--color-accent);
  font-weight: var(--weight-semibold);
}

.thumbs__insert {
  position: absolute;
  left: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-sm);
  height: 1rem;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-elevated);
  color: var(--color-text-muted);
  cursor: pointer;
  opacity: 0;
  transform: translateX(-50%);
  transition: opacity var(--duration-fast) var(--ease-out);
}

.thumbs__insert :deep(.lucide) {
  width: var(--icon-sm);
  height: var(--icon-sm);
}

.thumbs__content:hover .thumbs__insert,
.thumbs__insert:focus-visible {
  opacity: 1;
}

.thumbs__insert:hover {
  border-color: var(--color-accent);
  color: var(--color-accent);
}

.thumbs__insert:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}
</style>
