<script setup lang="ts">
/**
 * Collapsible column of page thumbnails, where the notebook is organized:
 *
 * - click to go to a page; Ctrl/Cmd+click and Shift+click select several;
 * - drag (mouse or pen) to reorder the selected pages;
 * - context menu and keys to duplicate, rotate, move and delete them (all undoable);
 * - a "+" between pages and the context menu insert a blank page there, from a menu of templates.
 *
 * Only the thumbnails near the visible part of the strip are mounted.
 */
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FilePlus,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MarkdownObject } from '@shared/notebook'
import type { PageTemplate } from '@shared/page-template'
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  DropdownMenu,
  Tooltip,
} from '@/components/ui'
import { useViewerContext } from '@/composables/useViewerContext'
import { pageRange } from '@/lib/page-operations'
import { computeLayout, visibleRange } from '@/lib/viewer-layout'
import { useNotebookStore } from '@/stores/notebook'
import BlankPageMenuItems from './BlankPageMenuItems.vue'
import PageCanvas from './PageCanvas.vue'

/** Thumbnail width in CSS px. */
const THUMB_WIDTH = 112
/** Room under each thumbnail for its number and the insert button. */
const OPTIONS = { gap: 40, padding: 12 }
/** Pointer travel before a press on a thumbnail becomes a drag. */
const DRAG_THRESHOLD = 6
/** Distance from the strip edges where a drag scrolls it. */
const EDGE = 40

/** The blank page dialog was asked for, to insert after the page at `at`. */
const emit = defineEmits<{ moreBlankOptions: [at: number] }>()

const { t } = useI18n()
const notebook = useNotebookStore()
const { sizes, strokesByPage, marksByPage, cropsByPage, markdownByPage } = useViewerContext()

const scroller = ref<HTMLElement | null>(null)
const view = reactive({ width: 0, height: 0, scrollTop: 0 })

const pages = computed(() => notebook.board?.pages ?? [])
const current = computed(() =>
  Math.min(Math.max(notebook.currentPageIndex, 0), Math.max(pages.value.length - 1, 0)),
)
/** Pages the commands act on, as a set of ids (see `targetPageIds`). */
const targets = computed(() => {
  void notebook.currentPageIndex
  void notebook.selection
  return new Set(notebook.targetPageIds())
})

const layout = computed(() => computeLayout(sizes.value, 1, view.width, OPTIONS, THUMB_WIDTH))

const NO_BLOCKS: MarkdownObject[] = []

const items = computed(() => {
  const [start, end] = visibleRange(layout.value, view.scrollTop, view.height, view.height / 2)
  return layout.value.rects.slice(start, end).map((rect) => {
    const page = pages.value[rect.index]!
    return {
      rect,
      page,
      strokes: strokesByPage.value.get(page.id) ?? [],
      marks: marksByPage.value.get(page.id) ?? [],
      crops: cropsByPage.value.get(page.id) ?? [],
      blocks: markdownByPage.value.get(page.id) ?? NO_BLOCKS,
      selected: targets.value.has(page.id),
    }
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

async function focusThumb(index: number): Promise<void> {
  await nextTick()
  reveal(index)
  await nextTick()
  scroller.value?.querySelector<HTMLElement>(`[data-thumb-index="${index}"]`)?.focus()
}

// ---------------------------------------------------------------------------------------------
// Selection

/** Where a Shift+click range starts: the page last clicked without Shift. */
let anchorId: string | null = null

function anchorIndex(): number {
  const index = anchorId ? pages.value.findIndex((p) => p.id === anchorId) : -1
  return index >= 0 ? index : current.value
}

/** Click, Ctrl/Cmd+click (toggle) and Shift+click (range) on thumbnail `index`. */
function choose(index: number, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  const page = pages.value[index]
  if (!page) return
  if (event.shiftKey) {
    notebook.selectPages(pageRange(pages.value, anchorIndex(), index))
  } else if (event.ctrlKey || event.metaKey) {
    const chosen = new Set(targets.value)
    if (chosen.has(page.id) && chosen.size > 1) {
      chosen.delete(page.id)
      notebook.selectPages([...chosen])
      return
    }
    chosen.add(page.id)
    notebook.selectPages([...chosen])
    anchorId = page.id
  } else {
    notebook.selectPages([page.id])
    anchorId = page.id
  }
  notebook.currentPageIndex = index
}

let suppressClick = false

function onThumbClick(index: number, event: MouseEvent): void {
  if (suppressClick) {
    suppressClick = false
    return
  }
  choose(index, event)
}

// ---------------------------------------------------------------------------------------------
// Drag to reorder

const drag = reactive({ active: false, dropIndex: -1 })
let press: { id: number; x: number; y: number; index: number } | null = null
let lastPointerY = 0
let edgeFrame = 0

/** Insertion index for a pointer at viewport `clientY`: before the first page below its middle. */
function dropIndexAt(clientY: number): number {
  const el = scroller.value!
  const y = clientY - el.getBoundingClientRect().top + el.scrollTop
  const rects = layout.value.rects
  const index = rects.findIndex((r) => y < r.top + r.height / 2)
  return index < 0 ? rects.length : index
}

const indicatorTop = computed(() => {
  const rects = layout.value.rects
  if (!drag.active || rects.length === 0) return 0
  const rect = rects[drag.dropIndex]
  if (rect) return rect.top - 8
  const last = rects[rects.length - 1]!
  return last.top + last.height + 8
})

function edgeScroll(): void {
  const el = scroller.value
  if (!el || !drag.active) return
  const box = el.getBoundingClientRect()
  const step = lastPointerY < box.top + EDGE ? -12 : lastPointerY > box.bottom - EDGE ? 12 : 0
  if (step !== 0) {
    el.scrollTop += step
    view.scrollTop = el.scrollTop
    drag.dropIndex = dropIndexAt(lastPointerY)
  }
  edgeFrame = requestAnimationFrame(edgeScroll)
}

function onThumbPointerDown(index: number, event: PointerEvent): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  press = { id: event.pointerId, x: event.clientX, y: event.clientY, index }
}

function onPointerMove(event: PointerEvent): void {
  if (!press || event.pointerId !== press.id) return
  lastPointerY = event.clientY
  if (!drag.active) {
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return
    const page = pages.value[press.index]
    if (!page) return
    // Dragging an unselected page drags just that page.
    if (!targets.value.has(page.id)) choose(press.index, event)
    scroller.value?.setPointerCapture(event.pointerId)
    drag.active = true
    edgeFrame = requestAnimationFrame(edgeScroll)
  }
  drag.dropIndex = dropIndexAt(event.clientY)
}

function endDrag(drop: boolean): void {
  cancelAnimationFrame(edgeFrame)
  if (drag.active) {
    suppressClick = true
    // A drop outside a thumbnail fires no click: do not swallow the next one.
    setTimeout(() => (suppressClick = false), 0)
    if (drop) notebook.movePages(notebook.targetPageIds(), drag.dropIndex)
  }
  drag.active = false
  drag.dropIndex = -1
  press = null
}

function onPointerUp(event: PointerEvent): void {
  if (press && event.pointerId === press.id) endDrag(true)
}

// ---------------------------------------------------------------------------------------------
// Commands

function duplicate(): void {
  notebook.duplicatePages(notebook.targetPageIds())
}

function rotate(delta: 90 | -90): void {
  notebook.rotatePages(notebook.targetPageIds(), delta)
}

function move(delta: 1 | -1): void {
  notebook.movePagesBy(notebook.targetPageIds(), delta)
}

function remove(): void {
  notebook.deletePages(notebook.targetPageIds())
}

/** Page the context menu was opened on, which need not be the current one of a selection. */
const contextIndex = ref(0)
/** Id of the page whose "+" menu is open. */
const insertMenu = ref<string | null>(null)

async function insertAfter(index: number, template?: PageTemplate | 'markdown'): Promise<void> {
  try {
    await notebook.addBlankPageQuick(template, index)
  } catch (error) {
    console.error('Could not add the page', error)
  }
}

/** A right click on a page outside the selection selects that page first. */
function onContextMenu(event: MouseEvent): void {
  const thumb = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-thumb-index]')
  contextIndex.value = thumb ? Number(thumb.dataset['thumbIndex']) : current.value
  if (!thumb) return
  const index = contextIndex.value
  const page = pages.value[index]
  if (page && !targets.value.has(page.id))
    choose(index, { shiftKey: false, ctrlKey: false, metaKey: false })
}

async function onKeydown(event: KeyboardEvent): Promise<void> {
  if (event.key === 'Escape' && drag.active) {
    event.preventDefault()
    endDrag(false)
    return
  }
  if (!(event.target instanceof HTMLElement) || !event.target.matches('.thumbs__page')) return
  const mod = event.ctrlKey || event.metaKey
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step !== 0 && event.altKey) {
    event.preventDefault()
    move(step)
    await focusThumb(current.value)
  } else if (step !== 0) {
    event.preventDefault()
    const next = Math.min(Math.max(current.value + step, 0), pages.value.length - 1)
    choose(next, { shiftKey: event.shiftKey, ctrlKey: false, metaKey: false })
    await focusThumb(next)
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    remove()
    if (pages.value.length > 0) await focusThumb(current.value)
  } else if (mod && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    notebook.selectPages(pages.value.map((p) => p.id))
  }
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
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(edgeFrame)
})
</script>

<template>
  <nav class="thumbs" :aria-label="t('viewer.thumbnails')" data-testid="thumbnails">
    <ContextMenu>
      <template #trigger>
        <div
          ref="scroller"
          class="thumbs__scroller"
          :class="{ 'thumbs__scroller--dragging': drag.active }"
          @scroll.passive="onScroll"
          @keydown="onKeydown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="endDrag(false)"
          @contextmenu="onContextMenu"
        >
          <div class="thumbs__content" :style="{ height: `${layout.height}px` }">
            <template v-for="item in items" :key="item.page.id">
              <button
                type="button"
                class="thumbs__page"
                :class="{
                  'thumbs__page--current': item.rect.index === current,
                  'thumbs__page--selected': item.selected,
                }"
                :style="{
                  transform: `translate(${item.rect.left}px, ${item.rect.top}px)`,
                  width: `${item.rect.width}px`,
                  height: `${item.rect.height}px`,
                }"
                :aria-label="t('viewer.pageLabel', { number: item.rect.index + 1 })"
                :aria-current="item.rect.index === current ? 'page' : undefined"
                :aria-pressed="item.selected"
                :data-thumb-index="item.rect.index"
                :data-page-id="item.page.id"
                :data-template="item.page.type === 'blank' ? item.page.template : undefined"
                data-testid="thumbnail"
                @pointerdown="onThumbPointerDown(item.rect.index, $event)"
                @click="onThumbClick(item.rect.index, $event)"
              >
                <PageCanvas
                  :page="item.page"
                  :width="item.rect.width"
                  :height="item.rect.height"
                  :strokes="item.strokes"
                  :marks="item.marks"
                  :crops="item.crops"
                  :blocks="item.blocks"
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
              <DropdownMenu
                side="right"
                :open="insertMenu === item.page.id"
                @update:open="insertMenu = $event ? item.page.id : null"
              >
                <template #trigger>
                  <Tooltip
                    :content="t('viewer.insertBlank')"
                    side="right"
                    :disabled="insertMenu === item.page.id"
                  >
                    <button
                      type="button"
                      class="thumbs__insert"
                      :style="{ top: `${item.rect.top + item.rect.height + 20}px` }"
                      :aria-label="t('viewer.insertBlankAfter', { number: item.rect.index + 1 })"
                      data-testid="insert-blank"
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  </Tooltip>
                </template>
                <BlankPageMenuItems
                  menu="dropdown"
                  @add="insertAfter(item.rect.index, $event)"
                  @more="emit('moreBlankOptions', item.rect.index)"
                />
              </DropdownMenu>
            </template>
            <div
              v-if="drag.active"
              class="thumbs__drop"
              :style="{ top: `${indicatorTop}px` }"
              data-testid="drop-indicator"
            />
          </div>
        </div>
      </template>
      <ContextMenuItem shortcut="Mod+D" @select="duplicate">
        <template #icon><Copy aria-hidden="true" /></template>
        {{ t('pages.duplicate') }}
      </ContextMenuItem>
      <ContextMenuItem shortcut="Mod+]" @select="rotate(90)">
        <template #icon><RotateCw aria-hidden="true" /></template>
        {{ t('pages.rotateRight') }}
      </ContextMenuItem>
      <ContextMenuItem shortcut="Mod+[" @select="rotate(-90)">
        <template #icon><RotateCcw aria-hidden="true" /></template>
        {{ t('pages.rotateLeft') }}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem shortcut="Alt+ArrowUp" @select="move(-1)">
        <template #icon><ArrowUp aria-hidden="true" /></template>
        {{ t('pages.moveUp') }}
      </ContextMenuItem>
      <ContextMenuItem shortcut="Alt+ArrowDown" @select="move(1)">
        <template #icon><ArrowDown aria-hidden="true" /></template>
        {{ t('pages.moveDown') }}
      </ContextMenuItem>
      <ContextMenuSub :label="t('viewer.insertBlank')">
        <template #icon><FilePlus aria-hidden="true" /></template>
        <BlankPageMenuItems
          menu="context"
          @add="insertAfter(contextIndex, $event)"
          @more="emit('moreBlankOptions', contextIndex)"
        />
      </ContextMenuSub>
      <ContextMenuSeparator />
      <ContextMenuItem shortcut="Delete" danger @select="remove">
        <template #icon><Trash2 aria-hidden="true" /></template>
        {{ t('pages.delete', targets.size) }}
      </ContextMenuItem>
    </ContextMenu>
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
  touch-action: pan-y;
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

.thumbs__page--selected::after {
  border-color: color-mix(in srgb, var(--color-accent) 55%, transparent);
  background: var(--color-accent-subtle);
}

.thumbs__page--current::after,
.thumbs__page--current:hover::after {
  border-color: var(--color-accent);
}

.thumbs__scroller--dragging {
  cursor: grabbing;
  user-select: none;
}

.thumbs__scroller--dragging .thumbs__insert {
  visibility: hidden;
}

.thumbs__drop {
  position: absolute;
  left: var(--space-2);
  right: var(--space-2);
  height: 3px;
  margin-top: -1px;
  border-radius: var(--radius-full);
  background: var(--color-accent);
  pointer-events: none;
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
.thumbs__insert[aria-expanded='true'],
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
