<script setup lang="ts">
/**
 * One page drawn at a given CSS size: the page bitmap (PDF or blank template) with its committed
 * strokes on top. Used by the viewer and the thumbnail strip.
 *
 * While a sharper bitmap renders (after zooming, say) the best cached one is shown stretched, so
 * the page never flashes empty. Re-renders wait for the size to settle.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { MarkObject, NotebookPage, StrokeObject } from '@shared/notebook'
import { useViewerContext } from '@/composables/useViewerContext'
import { highlighterBlend } from '@shared/ink'
import { drawMarks, drawStrokes, pageTransform } from '@/lib/page-canvas'
import { bitmapWidth } from '@/lib/viewer-layout'

const props = withDefaults(
  defineProps<{
    page: NotebookPage
    /** CSS size of the page box. */
    width: number
    height: number
    strokes?: readonly StrokeObject[]
    /** Shapes and text boxes, drawn over the pen ink. */
    marks?: readonly MarkObject[]
    /** Wait this long after a size change before rendering a sharper bitmap. */
    settleMs?: number
  }>(),
  { strokes: () => [], marks: () => [], settleMs: 120 },
)

const { renderer } = useViewerContext()
const bitmapCanvas = ref<HTMLCanvasElement | null>(null)
const inkCanvas = ref<HTMLCanvasElement | null>(null)
/** Highlighter ink has its own layer under the pen, so CSS can blend it with the page. */
const highlightCanvas = ref<HTMLCanvasElement | null>(null)
const blend = computed(() =>
  highlighterBlend(props.page.type === 'blank' ? props.page.background : undefined),
)
/** The bitmap on screen is the one wanted for the current size (not a stretched stand-in). */
const sharp = ref(false)

let controller: AbortController | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let shownKey: string | null = null
let shownWidth = 0

const pixelRatio = (): number => window.devicePixelRatio || 1

function show(bitmap: HTMLCanvasElement, key: string): void {
  const canvas = bitmapCanvas.value
  if (!canvas) return
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  shownKey = key
  shownWidth = bitmap.width
}

function cancel(): void {
  controller?.abort()
  controller = null
  if (timer) clearTimeout(timer)
  timer = null
}

function refreshBitmap(): void {
  cancel()
  const key = renderer.key(props.page)
  if (!key || props.width <= 0) return
  const width = bitmapWidth(props.width, props.height / props.width, pixelRatio())
  const exact = renderer.cache.get(key, width)
  if (exact) {
    if (shownKey !== key || shownWidth !== width) show(exact, key)
    sharp.value = true
    return
  }
  sharp.value = false
  // Stand-in: the sharpest cached copy, unless this page already shows one.
  if (shownKey !== key) {
    const best = renderer.cache.best(key)
    if (best) show(best, key)
  }
  const run = (): void => {
    const own = new AbortController()
    controller = own
    void renderer.render(props.page, width, own.signal).then((bitmap) => {
      if (own.signal.aborted || !bitmap) return
      show(bitmap, key)
      sharp.value = true
    })
  }
  // Nothing on screen yet: render now. Otherwise let a zoom gesture finish first.
  if (shownKey === key) timer = setTimeout(run, props.settleMs)
  else run()
}

function drawLayer(canvas: HTMLCanvasElement, tool: StrokeObject['tool']): void {
  const base = renderer.baseSize(props.page)
  const strokes = props.strokes.filter((s) => s.tool === tool)
  const marks = tool === 'pen' ? props.marks : []
  if ((strokes.length === 0 && marks.length === 0) || !base) {
    if (canvas.width !== 0) canvas.width = 0
    return
  }
  const ratio = Math.min(pixelRatio(), Math.sqrt(8_000_000 / (props.width * props.height)))
  canvas.width = Math.max(1, Math.round(props.width * ratio))
  canvas.height = Math.max(1, Math.round(props.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  const scale = pageTransform(ctx, base, props.page.rotation, canvas.width, canvas.height)
  drawStrokes(ctx, strokes, scale)
  drawMarks(ctx, marks, scale)
  ctx.restore()
}

let inkFrame = 0
function refreshInk(): void {
  cancelAnimationFrame(inkFrame)
  inkFrame = requestAnimationFrame(() => {
    if (highlightCanvas.value) drawLayer(highlightCanvas.value, 'highlighter')
    if (inkCanvas.value) drawLayer(inkCanvas.value, 'pen')
  })
}

watch(
  () => [renderer.key(props.page), props.width, props.height] as const,
  () => refreshBitmap(),
)
watch(
  () => [props.strokes, props.marks, props.width, props.height, props.page.rotation] as const,
  () => refreshInk(),
)

onMounted(() => {
  refreshBitmap()
  refreshInk()
})
onBeforeUnmount(() => {
  cancel()
  cancelAnimationFrame(inkFrame)
})
</script>

<template>
  <div class="page-canvas" :data-rendered="sharp">
    <canvas ref="bitmapCanvas" class="page-canvas__layer page-canvas__bitmap" aria-hidden="true" />
    <canvas
      ref="highlightCanvas"
      class="page-canvas__layer"
      :style="{ mixBlendMode: blend }"
      data-ink="highlighter"
      aria-hidden="true"
    />
    <canvas ref="inkCanvas" class="page-canvas__layer" data-ink="pen" aria-hidden="true" />
  </div>
</template>

<style scoped>
.page-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--color-bg-elevated);
  isolation: isolate;
}

.page-canvas__layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
