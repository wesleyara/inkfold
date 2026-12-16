<script setup lang="ts">
/**
 * The page viewer: continuous vertical scroll or one page at a time, zoom (fit width, fit page,
 * Ctrl+wheel, pinch, shortcuts) that keeps the point under the cursor still, and pan with
 * Space+drag or the middle button.
 *
 * Only the pages near the viewport are mounted. Each mounted page stacks its layers: the page
 * bitmap and committed ink (`PageCanvas`), the PDF's links (`LinkLayer`), search results (`SearchLayer`) and the drawing surface (`InkLayer`). With the hand tool, dragging moves the pages.
 */
import {
  ChevronDown,
  ChevronUp,
  GalleryVertical,
  RectangleVertical,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'
import { buttonBit, isClickAction, isPress, resolvePress, type PressAction } from '@shared/input'
import type { PlacedObject, MarkdownObject, MarkObject, StrokeObject } from '@shared/notebook'
import {
  Button,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  IconButton,
  ToolGroup,
  Toolbar,
  ToolSeparator,
} from '@/components/ui'
import { usePageLinks } from '@/composables/usePageLinks'
import { useViewerContext } from '@/composables/useViewerContext'
import { linkBox } from '@/lib/page-links'
import {
  anchorAt,
  clampZoom,
  computeLayout,
  currentPageAt,
  DEFAULT_LAYOUT_OPTIONS,
  fitPageZoom,
  fitWidthZoom,
  scrollForAnchor,
  stepZoom,
  visibleRange,
  wheelZoomFactor,
  ZOOM_PRESETS,
  type ViewerLayout,
} from '@/lib/viewer-layout'
import { useInkStore } from '@/stores/ink'
import { useNotebookStore } from '@/stores/notebook'
import { usePreferencesStore } from '@/stores/preferences'
import { useSearchStore } from '@/stores/search'
import { useViewerStore, type ViewMode, type ZoomMode } from '@/stores/viewer'
import { useMarkdownEditStore } from '@/stores/markdownEdit'
import { useTextEditStore } from '@/stores/textEdit'
import ExternalLinkDialog from './ExternalLinkDialog.vue'
import InkLayer, { type InkPreview } from './InkLayer.vue'
import InkToolbar from './InkToolbar.vue'
import LinkLayer from './LinkLayer.vue'
import PageCanvas from './PageCanvas.vue'
import SearchBar from './SearchBar.vue'
import SearchLayer from './SearchLayer.vue'
import SelectionOverlay from './SelectionOverlay.vue'
import MarkdownBlockEditor from './MarkdownBlockEditor.vue'
import MarkdownBlocks from './MarkdownBlocks.vue'
import TextEditor from './TextEditor.vue'

const { t } = useI18n()
const notebook = useNotebookStore()
const viewer = useViewerStore()
const ink = useInkStore()
const preferences = usePreferencesStore()
const search = useSearchStore()
const { renderer, sizes, strokesByPage, marksByPage, cropsByPage, markdownByPage } =
  useViewerContext()
const markdownEdit = useMarkdownEditStore()
const textEdit = useTextEditStore()

const scroller = ref<HTMLElement | null>(null)
const viewport = reactive({ width: 0, height: 0, scrollTop: 0, scrollLeft: 0 })

const pages = computed(() => notebook.board?.pages ?? [])
const pageCount = computed(() => pages.value.length)
const current = computed(() =>
  Math.min(Math.max(notebook.currentPageIndex, 0), Math.max(pageCount.value - 1, 0)),
)

/** Indices (in the board) of the pages laid out: all of them, or only the current one. */
const laidOut = computed<number[]>(() => {
  if (pageCount.value === 0) return []
  if (viewer.mode === 'single') return [current.value]
  return pages.value.map((_, i) => i)
})

const zoom = computed(() => {
  const all = sizes.value
  if (viewport.width <= 0 || all.length === 0 || viewer.zoomMode === 'custom') return viewer.zoom
  const shown = viewer.mode === 'single' ? [all[current.value]!] : all
  if (viewer.zoomMode === 'fit-width') {
    // The widest page fits; narrower ones get margins.
    const widest = shown.reduce((a, b) => (b[0] > a[0] ? b : a))
    return fitWidthZoom(widest, viewport.width)
  }
  return Math.min(...shown.map((size) => fitPageZoom(size, viewport.width, viewport.height)))
})

const layout = computed<ViewerLayout>(() =>
  computeLayout(
    laidOut.value.map((i) => sizes.value[i]!),
    zoom.value,
    viewport.width,
  ),
)

const NO_STROKES: StrokeObject[] = []
const NO_MARKS: MarkObject[] = []
const NO_CROPS: PlacedObject[] = []
const NO_BLOCKS: MarkdownObject[] = []
/** The page being erased or rearranged, as it would look if the gesture ended now. */
const erasing = shallowRef<({ page: string } & InkPreview) | null>(null)

function preview(page: string, ink: InkPreview | null): void {
  erasing.value = ink ? { page, ...ink } : null
}

/** Mounted pages: the visible ones plus one screen above and below. */
const mounted = computed(() => {
  const [start, end] = visibleRange(
    layout.value,
    viewport.scrollTop,
    viewport.height,
    viewport.height,
  )
  return layout.value.rects.slice(start, end).map((rect) => {
    const index = laidOut.value[rect.index]!
    const page = pages.value[index]!
    const strokes = strokesByPage.value.get(page.id) ?? NO_STROKES
    const marks = marksByPage.value.get(page.id) ?? NO_MARKS
    const crops = cropsByPage.value.get(page.id) ?? NO_CROPS
    const gesture = erasing.value?.page === page.id ? erasing.value : null
    const shown = gesture ? gesture.strokes : strokes
    // The text being typed is drawn by its editor, not twice.
    const editing = textEdit.draft?.page === page.id ? textEdit.draft.id : null
    const shownMarks = (gesture ? gesture.marks : marks).filter((m) => m.id !== editing)
    const shownCrops = gesture ? gesture.crops : crops
    const blocks = markdownByPage.value.get(page.id) ?? NO_BLOCKS
    const shownBlocks = gesture ? gesture.blocks : blocks
    const writing = markdownEdit.draft?.page === page.id ? markdownEdit.draft.id : null
    return {
      rect,
      index,
      page,
      strokes,
      marks,
      crops,
      shown,
      shownMarks,
      shownCrops,
      blocks,
      shownBlocks,
      writing,
      size: renderer.baseSize(page),
    }
  })
})

// ---------------------------------------------------------------------------------------------
// Scrolling and the current page

/** Current page index last reported by (or applied to) the scroll position. */
let reported = -1
/** A scroll position set by code; its scroll event must not move the current page. */
let programmaticTop: number | null = null

function setScroll(left: number, top: number): void {
  const el = scroller.value
  if (!el) return
  el.scrollLeft = left
  el.scrollTop = top
  programmaticTop = el.scrollTop
  viewport.scrollLeft = el.scrollLeft
  viewport.scrollTop = el.scrollTop
}

let scrollFrame = 0
function onScroll(): void {
  hoveredLink.value = null
  cancelAnimationFrame(scrollFrame)
  scrollFrame = requestAnimationFrame(() => {
    const el = scroller.value
    if (!el) return
    viewport.scrollTop = el.scrollTop
    viewport.scrollLeft = el.scrollLeft
    if (programmaticTop !== null && Math.abs(el.scrollTop - programmaticTop) < 1) return
    programmaticTop = null
    if (viewer.mode !== 'continuous') return
    const at = currentPageAt(layout.value, el.scrollTop, el.clientHeight)
    const index = laidOut.value[at]
    if (index !== undefined && index !== notebook.currentPageIndex) {
      reported = index
      notebook.currentPageIndex = index
    }
  })
}

function scrollToPage(index: number): void {
  if (viewer.mode === 'single') {
    setScroll(viewport.scrollLeft, 0)
    return
  }
  const rect = layout.value.rects[laidOut.value.indexOf(index)]
  if (rect) setScroll(viewport.scrollLeft, rect.top - DEFAULT_LAYOUT_OPTIONS.padding)
}

function goToPage(index: number): void {
  if (pageCount.value === 0) return
  notebook.currentPageIndex = Math.min(Math.max(index, 0), pageCount.value - 1)
}

// ---------------------------------------------------------------------------------------------
// Keeping the view still when the layout changes (zoom, resize, pages added, sizes loaded)

/** Viewport point to keep still on the next layout change; the center when `null`. */
let pendingView: { x: number; y: number } | null = null
let savedAnchor: { pageId: string; u: number; v: number; x: number; y: number } | null = null
let previousLaidOut: number[] = []

watch(
  layout,
  (_next, prev) => {
    const el = scroller.value
    const view = pendingView ?? { x: viewport.width / 2, y: viewport.height / 2 }
    pendingView = null
    savedAnchor = null
    if (!el || !prev) return
    const anchor = anchorAt(prev, el.scrollLeft + view.x, el.scrollTop + view.y)
    const index = anchor ? previousLaidOut[anchor.index] : undefined
    const page = index === undefined ? undefined : pages.value[index]
    // `pages` may already be the new list: only trust the anchor if the page is still there.
    if (anchor && page) savedAnchor = { pageId: page.id, u: anchor.u, v: anchor.v, ...view }
  },
  { flush: 'pre' },
)

watch(
  layout,
  (next) => {
    previousLaidOut = laidOut.value
    const anchor = savedAnchor
    savedAnchor = null
    if (!anchor) return
    const at = laidOut.value.findIndex((i) => pages.value[i]?.id === anchor.pageId)
    if (at < 0) return
    const scroll = scrollForAnchor(
      next,
      { index: at, u: anchor.u, v: anchor.v },
      anchor.x,
      anchor.y,
      viewport.width,
      viewport.height,
    )
    if (scroll) setScroll(scroll.left, scroll.top)
  },
  { flush: 'post' },
)

// Runs after the layout watchers (created later), so a jump to a page wins over the anchor.
watch(
  () => notebook.currentPageIndex,
  (index) => {
    if (index === reported) return
    reported = index
    scrollToPage(index)
  },
  { flush: 'post' },
)

// Asked to show the current page again, such as by an outline entry for it.
watch(
  () => viewer.scrollRequest,
  () => scrollToPage(current.value),
  { flush: 'post' },
)

/** Space kept between a revealed part of a page and the edges, clear of the floating bars. */
const REVEAL_MARGIN = 72

/** Goes to a page and scrolls, if needed, so that a part of it is on screen. */
watch(
  () => viewer.revealRequest,
  async (request) => {
    if (!request) return
    goToPage(request.pageIndex)
    await nextTick()
    const page = pages.value[request.pageIndex]
    const rect = layout.value.rects[laidOut.value.indexOf(request.pageIndex)]
    const size = page && renderer.baseSize(page)
    const el = scroller.value
    if (!page || !rect || !size || !el) return
    const box = linkBox(request.rect, size, page.rotation)
    const left = rect.left + (box.left / 100) * rect.width
    const top = rect.top + (box.top / 100) * rect.height
    const width = (box.width / 100) * rect.width
    const height = (box.height / 100) * rect.height
    /** Where to scroll on one axis: stay if it is comfortably visible, else center it. */
    const place = (from: number, length: number, scroll: number, view: number): number =>
      from >= scroll + REVEAL_MARGIN && from + length <= scroll + view - REVEAL_MARGIN
        ? scroll
        : from + length / 2 - view / 2
    setScroll(
      place(left, width, el.scrollLeft, el.clientWidth),
      place(top, height, el.scrollTop, el.clientHeight),
    )
  },
  { flush: 'post' },
)

watch(
  () => viewer.mode,
  () => nextTick(() => scrollToPage(current.value)),
)

// ---------------------------------------------------------------------------------------------
// Zoom

/** Changes the zoom, keeping the viewport point `view` (default: the center) still. */
function zoomTo(value: number, view?: { x: number; y: number }): void {
  pendingView = view ?? null
  viewer.setZoom(value)
  // If the zoom did not actually change, the point must not leak into a later layout change.
  void nextTick(() => (pendingView = null))
}

/** Switches to a fit mode and frames the current page, which is what fitting is for. */
function setZoomMode(mode: ZoomMode): void {
  viewer.zoomMode = mode
  void nextTick(() => scrollToPage(current.value))
}

const zoomIn = (): void => zoomTo(stepZoom(zoom.value, 1))
const zoomOut = (): void => zoomTo(stepZoom(zoom.value, -1))
const zoomLabel = computed(() => t('viewer.zoomPercent', { percent: Math.round(zoom.value * 100) }))

function viewPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
  const box = scroller.value!.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

/** Wheel distance to the next page in single page mode, and the pause between flips. */
const FLIP_DISTANCE = 120
const FLIP_PAUSE_MS = 350
let flipAccumulated = 0
let lastFlip = 0

function onWheel(event: WheelEvent): void {
  const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1
  const deltaY = event.deltaY * lines
  if (event.ctrlKey || event.metaKey) {
    // Ctrl+wheel, and trackpad pinch (which Chromium reports as Ctrl+wheel).
    event.preventDefault()
    zoomTo(clampZoom(zoom.value * wheelZoomFactor(deltaY)), viewPoint(event))
    return
  }
  if (viewer.mode !== 'single' || deltaY === 0) return
  const el = scroller.value!
  const atTop = el.scrollTop <= 0
  const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1
  if ((deltaY > 0 && !atBottom) || (deltaY < 0 && !atTop)) {
    flipAccumulated = 0
    return
  }
  event.preventDefault()
  flipAccumulated += deltaY
  const now = performance.now()
  if (Math.abs(flipAccumulated) < FLIP_DISTANCE || now - lastFlip < FLIP_PAUSE_MS) return
  goToPage(current.value + Math.sign(flipAccumulated))
  flipAccumulated = 0
  lastFlip = now
}

// ---------------------------------------------------------------------------------------------
// Pan (Space+drag, middle button, inputs set to pan), drag to zoom, button clicks and touch pinch

/** Vertical drag, in CSS pixels, that doubles or halves the zoom. */
const ZOOM_DRAG_DOUBLE = 200

/** Whether the left mouse button moves the page, which decides the cursor. */
const mousePans = computed(
  () =>
    resolvePress({ pointerType: 'mouse', button: 0, buttons: 1 }, preferences, ink.tool)?.action ===
    'pan',
)

const {
  modHeld,
  hovered: hoveredLink,
  notice: linkNotice,
  confirming: confirmingLink,
  describe: describeLink,
  follow: followLink,
  openConfirmed: openLink,
  onPointerDown: onLinkPointerDown,
  onPointerMove: onLinkPointerMove,
} = usePageLinks()
/** Links are outlined while a click would follow them. */
const linksActive = computed(() => ink.tool === 'hand' || mousePans.value || modHeld.value)

const spaceHeld = ref(false)
const panning = ref(false)
interface Drag {
  kind: 'pan' | 'zoom'
  id: number
  /** `buttons` bit that keeps it going. */
  mask: number
  x: number
  y: number
  left: number
  top: number
  zoom: number
  /** Viewport point the zoom keeps still. */
  view: { x: number; y: number }
}
let drag: Drag | null = null
const touches = new Map<number, { x: number; y: number }>()
let pinch: { distance: number; zoom: number; x: number; y: number } | null = null

function touchDistance(): number {
  const [a, b] = [...touches.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}

function touchMiddle(): { clientX: number; clientY: number } {
  const [a, b] = [...touches.values()]
  return { clientX: (a!.x + b!.x) / 2, clientY: (a!.y + b!.y) / 2 }
}

function onPointerDown(event: PointerEvent): void {
  const el = scroller.value
  if (!el) return
  if (event.pointerType === 'touch') {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (touches.size === 2) {
      const { clientX, clientY } = touchMiddle()
      pinch = { distance: touchDistance(), zoom: zoom.value, x: clientX, y: clientY }
    }
    return
  }
  onPress(event)
}

/** A button click that acts at once. */
function click(action: PressAction): void {
  if (action === 'toggleEraser') ink.toggleEraser()
  else if (action === 'undo') notebook.undo()
  else if (action === 'redo') notebook.redo()
}

/** A mouse or pen button that went down, on its own or while another is held. */
function onPress(event: PointerEvent): void {
  const el = scroller.value!
  // The drawing surface took the press.
  if (event.defaultPrevented || drag || onScrollbar(event)) return
  const press = resolvePress(event, preferences, ink.tool)
  let kind: Drag['kind'] | null = null
  if (event.button === 0 && spaceHeld.value) kind = 'pan'
  // The middle button of a mouse always pans.
  else if (!press) kind = event.button === 1 ? 'pan' : null
  else if (press.action === 'pan' || press.action === 'zoom') kind = press.action
  else if (isClickAction(press.action)) {
    event.preventDefault()
    click(press.action)
    return
  }
  if (!kind) return
  event.preventDefault()
  el.setPointerCapture(event.pointerId)
  drag = {
    kind,
    id: event.pointerId,
    mask: buttonBit(press?.code ?? event.button),
    x: event.clientX,
    y: event.clientY,
    left: el.scrollLeft,
    top: el.scrollTop,
    zoom: zoom.value,
    view: viewPoint(event),
  }
  panning.value = kind === 'pan'
}

function endDrag(): void {
  drag = null
  panning.value = false
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pinch && touches.size === 2 && pinch.distance > 0) {
      const middle = touchMiddle()
      // The browser stops scrolling with two fingers once one finger is set to do something else.
      if (preferences.input.touch !== 'pan') {
        const el = scroller.value!
        el.scrollLeft -= middle.clientX - pinch.x
        el.scrollTop -= middle.clientY - pinch.y
        pinch.x = middle.clientX
        pinch.y = middle.clientY
      }
      zoomTo((pinch.zoom * touchDistance()) / pinch.distance, viewPoint(middle))
    }
    return
  }
  // Its button was released while the tip stays down, so no `pointerup` comes yet.
  if (drag && event.pointerId === drag.id && (event.buttons & drag.mask) === 0) endDrag()
  if (!drag) {
    if (isPress(event)) onPress(event)
    return
  }
  if (event.pointerId !== drag.id) return
  if (drag.kind === 'zoom') {
    const value = drag.zoom * 2 ** ((drag.y - event.clientY) / ZOOM_DRAG_DOUBLE)
    zoomTo(clampZoom(value), drag.view)
    return
  }
  const el = scroller.value!
  el.scrollLeft = drag.left - (event.clientX - drag.x)
  el.scrollTop = drag.top - (event.clientY - drag.y)
}

function onPointerUp(event: PointerEvent): void {
  if (touches.delete(event.pointerId) && touches.size < 2) pinch = null
  if (drag && event.pointerId === drag.id) endDrag()
}

/** A press on the scroller's own scrollbars, which must keep dragging them. */
function onScrollbar(event: PointerEvent): boolean {
  const el = scroller.value!
  return (
    event.target === el && (event.offsetX >= el.clientWidth || event.offsetY >= el.clientHeight)
  )
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName))

// ---------------------------------------------------------------------------------------------
// Keyboard

/** Viewer shortcuts, active while the notebook is on screen. */
function onWindowKeydown(event: KeyboardEvent): void {
  const onViewer =
    event.target === document.body ||
    (event.target instanceof Node && !!scroller.value?.contains(event.target))
  if (event.key === ' ' && onViewer && !isEditable(event.target)) {
    // Space alone pans with the mouse instead of scrolling a screen.
    if (!event.repeat) spaceHeld.value = true
    event.preventDefault()
    return
  }
  const mod = (event.ctrlKey || event.metaKey) && !event.altKey
  if (!mod) return
  if (event.key === '=' || event.key === '+') zoomIn()
  else if (event.key === '-' || event.key === '_') zoomOut()
  else if (event.key === '0' && !event.shiftKey) setZoomMode('fit-width')
  else return
  event.preventDefault()
}

function onWindowKeyup(event: KeyboardEvent): void {
  if (event.key === ' ') spaceHeld.value = false
}

const releaseSpace = (): void => {
  spaceHeld.value = false
}

/** Page keys while the viewer has focus. */
function onKeydown(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const single = viewer.mode === 'single'
  const el = scroller.value!
  const noHorizontalScroll = el.scrollWidth <= el.clientWidth
  let target: number | null = null
  if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = pageCount.value - 1
  else if (single && event.key === 'PageDown') target = current.value + 1
  else if (single && event.key === 'PageUp') target = current.value - 1
  else if (single && noHorizontalScroll && event.key === 'ArrowRight') target = current.value + 1
  else if (single && noHorizontalScroll && event.key === 'ArrowLeft') target = current.value - 1
  if (target === null) return
  event.preventDefault()
  goToPage(target)
}

// ---------------------------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null

function measure(): void {
  const el = scroller.value
  if (!el) return
  viewport.width = el.clientWidth
  viewport.height = el.clientHeight
}

onMounted(() => {
  measure()
  previousLaidOut = laidOut.value
  reported = notebook.currentPageIndex
  void nextTick(() => scrollToPage(current.value))
  resizeObserver = new ResizeObserver(() => measure())
  if (scroller.value) resizeObserver.observe(scroller.value)
  window.addEventListener('keydown', onWindowKeydown)
  window.addEventListener('keyup', onWindowKeyup)
  window.addEventListener('blur', releaseSpace)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  cancelAnimationFrame(scrollFrame)
  window.removeEventListener('keydown', onWindowKeydown)
  window.removeEventListener('keyup', onWindowKeyup)
  window.removeEventListener('blur', releaseSpace)
})

const modeItems = computed(() => [
  { value: 'continuous' as ViewMode, label: t('viewer.continuous'), icon: GalleryVertical },
  { value: 'single' as ViewMode, label: t('viewer.single'), icon: RectangleVertical },
])

defineExpose({ zoomTo, goToPage })
</script>

<template>
  <div class="viewer">
    <div v-if="pageCount > 0" class="viewer__tools">
      <InkToolbar />
    </div>
    <div
      ref="scroller"
      class="viewer__scroller"
      :class="{
        'viewer__scroller--grab': (spaceHeld || mousePans) && !panning,
        'viewer__scroller--grabbing': panning,
        'viewer__scroller--link': hoveredLink && !panning,
      }"
      tabindex="0"
      role="region"
      :aria-label="t('viewer.region')"
      data-testid="viewer"
      :data-zoom="zoom.toFixed(4)"
      @scroll.passive="onScroll"
      @wheel="onWheel"
      @keydown="onKeydown"
      @pointerdown.capture="onLinkPointerDown"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointermove.capture="onLinkPointerMove"
      @pointerleave="hoveredLink = null"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @mousedown.middle.prevent
      @auxclick.prevent
      @contextmenu.prevent
    >
      <div
        class="viewer__content"
        :style="{ width: `${layout.width}px`, height: `${layout.height}px` }"
      >
        <div
          v-for="item in mounted"
          :key="item.page.id"
          class="viewer__page"
          :style="{
            transform: `translate(${item.rect.left}px, ${item.rect.top}px)`,
            width: `${item.rect.width}px`,
            height: `${item.rect.height}px`,
          }"
          :data-page-index="item.index"
          data-testid="viewer-page"
          :aria-label="t('viewer.pageLabel', { number: item.index + 1 })"
          :role="linksActive ? 'group' : 'img'"
        >
          <PageCanvas
            :page="item.page"
            :width="item.rect.width"
            :height="item.rect.height"
            :strokes="item.shown"
            :marks="item.shownMarks"
            :crops="item.shownCrops"
          >
            <!-- Under the ink canvases, so ink written over a block shows on top of it. -->
            <MarkdownBlocks
              :page="item.page"
              :blocks="item.shownBlocks"
              :size="item.size"
              :width="item.rect.width"
              :height="item.rect.height"
              :hiding="item.writing"
            />
          </PageCanvas>
          <LinkLayer
            :page="item.page"
            :size="item.size"
            :active="linksActive"
            :describe="describeLink"
            @follow="followLink"
          />
          <SearchLayer v-if="search.open" :page="item.page" :size="item.size" />
          <InkLayer
            :page="item.page"
            :strokes="item.strokes"
            :marks="item.marks"
            :crops="item.crops"
            :blocks="item.blocks"
            :size="item.size"
            :width="item.rect.width"
            :height="item.rect.height"
            :panning="spaceHeld"
            @preview="preview(item.page.id, $event)"
          />
          <SelectionOverlay
            :page="item.page"
            :strokes="item.shown"
            :marks="item.shownMarks"
            :crops="item.shownCrops"
            :blocks="item.shownBlocks"
            :size="item.size"
            :width="item.rect.width"
            :height="item.rect.height"
          />
          <TextEditor
            :page="item.page"
            :size="item.size"
            :width="item.rect.width"
            :height="item.rect.height"
          />
          <MarkdownBlockEditor
            :page="item.page"
            :size="item.size"
            :width="item.rect.width"
            :height="item.rect.height"
          />
        </div>
      </div>
    </div>

    <SearchBar v-if="search.open && pageCount > 0" @close="scroller?.focus()" />

    <div
      v-if="hoveredLink"
      class="tooltip viewer__link-tip"
      role="tooltip"
      :style="{ left: `${hoveredLink.x}px`, top: `${hoveredLink.y}px` }"
      data-testid="link-tooltip"
    >
      {{ hoveredLink.text }}
    </div>
    <div v-if="linkNotice" class="viewer__notice" role="status" data-testid="link-notice">
      {{ linkNotice }}
    </div>
    <ExternalLinkDialog :url="confirmingLink" @close="confirmingLink = null" @open="openLink" />

    <div v-if="pageCount > 0" class="viewer__toolbar">
      <Toolbar :label="t('viewer.toolbar')">
        <ToolGroup v-model="viewer.mode" :items="modeItems" tooltip-side="top" />
        <ToolSeparator />
        <IconButton
          :label="t('viewer.zoomOut')"
          shortcut="Mod+-"
          tooltip-side="top"
          @click="zoomOut"
        >
          <ZoomOut />
        </IconButton>
        <DropdownMenu side="top" align="center">
          <template #trigger>
            <Button size="sm" variant="ghost" class="viewer__zoom" data-testid="zoom-menu">
              {{ zoomLabel }}
            </Button>
          </template>
          <DropdownMenuItem shortcut="Mod+0" @select="setZoomMode('fit-width')">
            {{ t('viewer.fitWidth') }}
          </DropdownMenuItem>
          <DropdownMenuItem @select="setZoomMode('fit-page')">
            {{ t('viewer.fitPage') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem v-for="preset in ZOOM_PRESETS" :key="preset" @select="zoomTo(preset)">
            {{ t('viewer.zoomPercent', { percent: Math.round(preset * 100) }) }}
          </DropdownMenuItem>
        </DropdownMenu>
        <IconButton :label="t('viewer.zoomIn')" shortcut="Mod+=" tooltip-side="top" @click="zoomIn">
          <ZoomIn />
        </IconButton>
        <ToolSeparator />
        <IconButton
          :label="t('viewer.previousPage')"
          tooltip-side="top"
          :disabled="current === 0"
          @click="goToPage(current - 1)"
        >
          <ChevronUp />
        </IconButton>
        <span
          class="viewer__position"
          data-testid="page-position"
          :aria-label="t('viewer.pageOfLabel', { current: current + 1, count: pageCount })"
        >
          {{ t('viewer.pageOf', { current: current + 1, count: pageCount }) }}
        </span>
        <IconButton
          :label="t('viewer.nextPage')"
          tooltip-side="top"
          :disabled="current >= pageCount - 1"
          @click="goToPage(current + 1)"
        >
          <ChevronDown />
        </IconButton>
      </Toolbar>
    </div>
  </div>
</template>

<style scoped>
.viewer {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: var(--color-canvas);
}

.viewer__tools {
  position: absolute;
  top: var(--space-2);
  left: 50%;
  transform: translateX(-50%);
  z-index: 1;
  white-space: nowrap;
}

/* The pages start under the tools, so no part of a page is ever hidden behind them. */
.viewer__scroller {
  position: absolute;
  inset: var(--space-12) 0 0;
  overflow: auto;
  background: var(--color-canvas);
  /* One finger scrolls natively; two-finger pinch is handled as zoom. */
  touch-action: pan-x pan-y;
  overscroll-behavior: contain;
}

.viewer__scroller:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: -2px;
}

.viewer__scroller--grab {
  cursor: grab;
}

.viewer__scroller--grabbing {
  cursor: grabbing;
  user-select: none;
}

.viewer__content {
  position: relative;
}

.viewer__page {
  position: absolute;
  top: 0;
  left: 0;
  box-shadow: var(--shadow-page);
  contain: strict;
}

.viewer__scroller--link :deep(*) {
  cursor: pointer !important;
}

.viewer__link-tip {
  position: fixed;
  overflow-wrap: anywhere;
  pointer-events: none;
  /* Not `transform`, which the tooltip's entry animation uses. */
  translate: -50% var(--space-1-5);
}

.viewer__notice {
  position: absolute;
  bottom: calc(var(--space-12) + var(--space-6));
  left: 50%;
  z-index: 1;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-md);
  font-size: var(--text-sm);
  white-space: nowrap;
  transform: translateX(-50%);
}

.viewer__toolbar {
  position: absolute;
  bottom: var(--space-4);
  left: 50%;
  transform: translateX(-50%);
  z-index: 1;
}

.viewer__zoom {
  min-width: 4rem;
  font-variant-numeric: tabular-nums;
}

.viewer__position {
  min-width: 4.5rem;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
}
</style>
