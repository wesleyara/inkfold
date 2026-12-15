<script setup lang="ts">
/**
 * One page drawn at a given CSS size: the page bitmap (PDF or blank template) with its committed
 * strokes on top. Used by the viewer and the thumbnail strip.
 *
 * While a sharper bitmap renders (after zooming, say) the best cached one is shown stretched, so
 * the page never flashes empty. Re-renders wait for the size to settle.
 */
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  CropObject,
  MarkdownObject,
  MarkObject,
  NotebookPage,
  PlacedObject,
  StrokeObject,
} from '@shared/notebook'
import { useViewerContext } from '@/composables/useViewerContext'
import { highlighterBlend } from '@shared/ink'
import { drawableBlocks } from '@/lib/markdown/block-bitmaps'
import { blockBitmaps } from '@/lib/markdown/thumb'
import { cachedImage, loadImage, naturalSize, onImageLoaded } from '@/lib/image-assets'
import {
  drawImageObject,
  drawMarks,
  drawStrokes,
  pageTransform,
  rotatedSize,
} from '@/lib/page-canvas'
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
    /** Regions of PDF pages and pictures placed here, drawn under the ink. */
    crops?: readonly PlacedObject[]
    /**
     * Markdown blocks to draw as small pictures (the thumbnail strip). The viewer leaves this out:
     * it draws them as DOM in the slot.
     */
    blocks?: readonly MarkdownObject[]
    /** Wait this long after a size change before rendering a sharper bitmap. */
    settleMs?: number
  }>(),
  { strokes: () => [], marks: () => [], crops: () => [], blocks: () => [], settleMs: 120 },
)

const { renderer } = useViewerContext()
const bitmapCanvas = ref<HTMLCanvasElement | null>(null)
const cropCanvas = ref<HTMLCanvasElement | null>(null)
const blockCanvas = ref<HTMLCanvasElement | null>(null)
const appContext = getCurrentInstance()!.appContext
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

/** Pixel width a crop needs on this canvas, in steps so a small zoom change reuses the bitmap. */
function cropWidth(crop: CropObject, base: readonly [number, number]): number {
  const cssPerPoint = props.width / rotatedSize([base[0], base[1]], props.page.rotation)[0]
  return Math.max(64, Math.ceil((crop.width * cssPerPoint * pixelRatio()) / 64) * 64)
}

let cropController: AbortController | null = null
let cropTimer: ReturnType<typeof setTimeout> | null = null

function cancelCrops(): void {
  cropController?.abort()
  cropController = null
  if (cropTimer) clearTimeout(cropTimer)
  cropTimer = null
}

/** Draws the crops that have a bitmap (a stand-in while a sharper one renders). */
function paintCrops(): void {
  const canvas = cropCanvas.value
  const base = renderer.baseSize(props.page)
  if (!canvas) return
  if (props.crops.length === 0 || !base) {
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
  ctx.imageSmoothingQuality = 'high'
  for (const crop of props.crops) {
    if (crop.type === 'image') {
      const picture = cachedImage(crop.asset)
      if (picture) drawImageObject(ctx, crop, picture, naturalSize(picture), scale)
      else void loadImage(crop.asset)
      continue
    }
    const key = renderer.cropKey(crop)
    if (!key) continue
    const bitmap = renderer.cache.get(key, cropWidth(crop, base)) ?? renderer.cache.best(key)
    if (bitmap) {
      ctx.drawImage(bitmap, crop.x * scale, crop.y * scale, crop.width * scale, crop.height * scale)
    }
  }
  ctx.restore()
}

/** Paints what is cached now, then renders the sharpness the crops still lack. */
function refreshCrops(): void {
  cancelCrops()
  paintCrops()
  const base = renderer.baseSize(props.page)
  if (!base || props.crops.length === 0) return
  const missing = props.crops.filter((crop): crop is CropObject => {
    if (crop.type === 'image') return false
    const key = renderer.cropKey(crop)
    return !!key && !renderer.cache.get(key, cropWidth(crop, base))
  })
  if (missing.length === 0) return
  const run = (): void => {
    const own = new AbortController()
    cropController = own
    for (const crop of missing) {
      void renderer.renderCrop(crop, cropWidth(crop, base), own.signal).then((bitmap) => {
        if (!own.signal.aborted && bitmap) paintCrops()
      })
    }
  }
  // A crop with nothing to show yet renders at once; otherwise let a zoom gesture finish.
  const blankNow = missing.some((crop) => {
    const key = renderer.cropKey(crop)
    return key && !renderer.cache.best(key)
  })
  if (blankNow) run()
  else cropTimer = setTimeout(run, props.settleMs)
}

/** Draws the pictures of the Markdown blocks that are ready and renders the rest. */
function paintBlocks(): void {
  const canvas = blockCanvas.value
  const base = renderer.baseSize(props.page)
  const blocks = drawableBlocks(props.blocks)
  if (!canvas) return
  if (blocks.length === 0 || !base) {
    if (canvas.width !== 0) canvas.width = 0
    return
  }
  const bitmaps = blockBitmaps(appContext)
  const ratio = Math.min(pixelRatio(), Math.sqrt(8_000_000 / (props.width * props.height)))
  canvas.width = Math.max(1, Math.round(props.width * ratio))
  canvas.height = Math.max(1, Math.round(props.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  const scale = pageTransform(ctx, base, props.page.rotation, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  const wanted = props.blocks
  for (const block of blocks) {
    const picture = bitmaps.get(block)
    if (picture) {
      ctx.drawImage(
        picture,
        block.x * scale,
        block.y * scale,
        block.width * scale,
        block.height * scale,
      )
    } else {
      void bitmaps.request(block).then((done) => {
        // Paint once, unless the blocks changed meanwhile (their own watch repaints then).
        if (done && wanted === props.blocks) paintBlocks()
      })
    }
  }
  ctx.restore()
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
  () =>
    [
      props.blocks,
      props.width,
      props.height,
      props.page.rotation,
      renderer.baseSize(props.page),
    ] as const,
  () => paintBlocks(),
)
watch(
  () => [props.strokes, props.marks, props.width, props.height, props.page.rotation] as const,
  () => refreshInk(),
)
watch(
  () =>
    [
      props.crops,
      props.width,
      props.height,
      props.page.rotation,
      renderer.baseSize(props.page),
    ] as const,
  () => refreshCrops(),
)

let stopImages: (() => void) | null = null

onMounted(() => {
  // A picture that finished decoding shows without waiting for another change.
  stopImages = onImageLoaded(() => {
    if (props.crops.some((c) => c.type === 'image')) paintCrops()
  })
  refreshBitmap()
  refreshInk()
  refreshCrops()
  paintBlocks()
})
onBeforeUnmount(() => {
  stopImages?.()
  cancel()
  cancelCrops()
  cancelAnimationFrame(inkFrame)
})
</script>

<template>
  <div class="page-canvas" :data-rendered="sharp">
    <canvas ref="bitmapCanvas" class="page-canvas__layer page-canvas__bitmap" aria-hidden="true" />
    <canvas ref="cropCanvas" class="page-canvas__layer" data-layer="crops" aria-hidden="true" />
    <canvas ref="blockCanvas" class="page-canvas__layer" data-layer="markdown" aria-hidden="true" />
    <slot />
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
