<script setup lang="ts">
/**
 * The drawing surface of one page: captures the pen (or mouse), shows the stroke being drawn on
 * its own canvas and hands the result to the notebook when the pen is lifted. It is also the
 * eraser, previewing what is left until the gesture ends.
 *
 * What each input does comes from the preferences (`@shared/input`). Presses that pan are left to
 * the viewer, and so are the middle button and Space+drag.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  DEFAULT_PRESSURE,
  erase,
  highlighterBlend,
  HIGHLIGHTER_ALPHA,
  inkPoint,
  strokeOutline,
  type InkTool,
  type Point,
} from '@shared/ink'
import { inContact, isPress, resolvePress, type PressAction } from '@shared/input'
import type { NotebookPage, StrokeObject, StrokePoint } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fillOutline, pageTransform, rotatedSize, toPagePoint } from '@/lib/page-canvas'
import { useInkStore } from '@/stores/ink'
import { useNotebookStore } from '@/stores/notebook'
import { usePreferencesStore } from '@/stores/preferences'

const props = defineProps<{
  page: NotebookPage
  /** The page's strokes, as saved. */
  strokes: readonly StrokeObject[]
  /** Unrotated size in points; `null` while a PDF page is loading (nothing can be drawn yet). */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
  /** Space is held: the drag belongs to the viewer. */
  panning: boolean
}>()

const emit = defineEmits<{
  /** What the page's strokes look like during an eraser gesture; `null` when it ends. */
  preview: [strokes: StrokeObject[] | null]
}>()

const ink = useInkStore()
const preferences = usePreferencesStore()
const notebook = useNotebookStore()
const canvas = ref<HTMLCanvasElement | null>(null)

interface Drawing {
  kind: 'draw'
  pointer: number
  tool: InkTool
  color: string
  width: number
  points: StrokePoint[]
}

interface Erasing {
  kind: 'erase'
  pointer: number
  radius: number
  last: Point
  /** What is left of each stroke the page had when the gesture started. */
  groups: Map<string, readonly StrokeObject[]>
  changed: Set<string>
}

let gesture: Drawing | Erasing | null = null
/** A pen is over the page: stop the browser from scrolling with it. */
const penNear = ref(false)
/** Where the eraser circle is drawn, in page points. */
let cursor: Point | null = null

const idle = computed(() => ink.tool === 'hand' || props.panning)
/** What the left mouse button does, which decides the cursor. */
const mouseAction = computed(
  () => actionOf({ pointerType: 'mouse', button: 0, buttons: 1 }) ?? 'none',
)

// ---------------------------------------------------------------------------------------------
// The canvas

/** Sizes the canvas (only when needed) and clears it. Returns its context in page points. */
function prepare(): { ctx: CanvasRenderingContext2D; scale: number } | null {
  const el = canvas.value
  if (!el || !props.size) return null
  const ratio = Math.min(
    window.devicePixelRatio || 1,
    Math.sqrt(8_000_000 / (props.width * props.height)),
  )
  const width = Math.max(1, Math.round(props.width * ratio))
  const height = Math.max(1, Math.round(props.height * ratio))
  if (el.width !== width || el.height !== height) {
    el.width = width
    el.height = height
  }
  const ctx = el.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const scale = pageTransform(ctx, props.size, props.page.rotation, width, height)
  return { ctx, scale }
}

/** Releases the canvas memory. */
function wipe(): void {
  if (canvas.value && canvas.value.width !== 0) canvas.value.width = 0
}

const blend = ref<'normal' | 'multiply' | 'screen'>('normal')

/**
 * The stroke being drawn: only where the pen has been. The browser's predicted events are not
 * drawn, because they overshoot when the pen turns and show up as loose tails at the tip.
 */
function paintStroke(drawing: Drawing): void {
  const surface = prepare()
  if (!surface) return
  const { tool, width, color, points } = drawing
  fillOutline(surface.ctx, strokeOutline({ tool, width, points }), color, surface.scale)
}

/** The eraser's circle: a mid gray shows on white and on dark paper, whatever the app theme. */
function paintCursor(): void {
  const surface = cursor ? prepare() : null
  if (!surface || !cursor) return wipe()
  const { ctx, scale } = surface
  ctx.lineWidth = window.devicePixelRatio || 1
  ctx.strokeStyle = '#5a6370'
  ctx.beginPath()
  ctx.arc(cursor[0] * scale, cursor[1] * scale, (ink.eraserSize / 2) * scale, 0, Math.PI * 2)
  ctx.stroke()
}

// ---------------------------------------------------------------------------------------------
// Pointer input

function pagePoint(event: PointerEvent): Point {
  const box = canvas.value!.getBoundingClientRect()
  return toPagePoint(
    event.clientX - box.left,
    event.clientY - box.top,
    props.size!,
    props.page.rotation,
    box.width,
    box.height,
  )
}

function sample(event: PointerEvent): StrokePoint {
  // Not limited to `pen`: some tablet drivers report as a mouse but still send pressure, and a
  // real mouse reports 0.5 anyway.
  const pressure = ink.pressure && event.pressure > 0 ? event.pressure : DEFAULT_PRESSURE
  const [x, y] = pagePoint(event)
  return inkPoint(x, y, pressure)
}

/** Every position since the last event, not just the latest one. */
function coalesced(event: PointerEvent): PointerEvent[] {
  const events = event.getCoalescedEvents?.() ?? []
  return events.length > 0 ? events : [event]
}

/** What this press (or hover) does; `null` for buttons that are not configurable. */
function actionOf(event: {
  pointerType: string
  button: number
  buttons: number
}): PressAction | null {
  return resolvePress(event, preferences, ink.tool)?.action ?? null
}

function eraseTo(erasing: Erasing, to: Point): void {
  const from = erasing.last
  erasing.last = to
  let changed = false
  for (const [id, group] of erasing.groups) {
    const left = erase(group, from, to, erasing.radius, ink.eraserMode)
    if (left === group) continue
    erasing.groups.set(id, left)
    erasing.changed.add(id)
    changed = true
  }
  if (changed) emit('preview', [...erasing.groups.values()].flat())
}

/** A finger's gesture, which a second finger turns into a pinch: nothing is drawn or erased. */
function onSecondFinger(event: PointerEvent): void {
  if (!gesture || event.pointerType !== 'touch' || event.pointerId === gesture.pointer) return
  stopWatchingFingers()
  gesture = null
  cursor = null
  wipe()
  emit('preview', null)
}

const stopWatchingFingers = (): void =>
  window.removeEventListener('pointerdown', onSecondFinger, true)

function onPointerDown(event: PointerEvent): void {
  if (gesture || !props.size || idle.value) return
  // Only the first finger draws; the others make a pinch.
  if (event.pointerType === 'touch' && !event.isPrimary) return
  const action = actionOf(event)
  // Panning, zooming and click actions are the viewer's job.
  if (action !== 'draw' && action !== 'erase' && action !== 'pen' && action !== 'highlighter') {
    // Tells the viewer an ignored press is taken.
    if (action === 'none') event.preventDefault()
    return
  }
  // A side button held in the air: wait for the tip to touch.
  if (!inContact(event)) return
  // Tells the viewer the press is taken; it also stops text selection and the focus change.
  event.preventDefault()
  const el = canvas.value!
  el.setPointerCapture(event.pointerId)
  el.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
  if (event.pointerType === 'touch') window.addEventListener('pointerdown', onSecondFinger, true)
  // A held button may draw with its own tool, without changing the active one. `draw` never
  // resolves with the eraser or the hand active: those became `erase` and `pan`.
  const tool = action === 'erase' ? 'eraser' : action === 'draw' ? (ink.tool as InkTool) : action
  if (tool === 'eraser') {
    const at = pagePoint(event)
    gesture = {
      kind: 'erase',
      pointer: event.pointerId,
      radius: ink.eraserSize / 2,
      last: at,
      groups: new Map(props.strokes.map((s) => [s.id, [s]])),
      changed: new Set(),
    }
    blend.value = 'normal'
    cursor = at
    eraseTo(gesture, at)
    paintCursor()
    return
  }
  const settings = ink[tool]
  gesture = {
    kind: 'draw',
    pointer: event.pointerId,
    tool,
    color: tool === 'highlighter' ? settings.color + HIGHLIGHTER_ALPHA : settings.color,
    width: settings.width,
    points: [sample(event)],
  }
  blend.value =
    tool === 'highlighter'
      ? highlighterBlend(props.page.type === 'blank' ? props.page.background : undefined)
      : 'normal'
  paintStroke(gesture)
}

/** Adds the position unless the pen has not really moved. */
function extend(drawing: Drawing, event: PointerEvent): void {
  const point = sample(event)
  const last = drawing.points[drawing.points.length - 1]!
  if (Math.hypot(point[0] - last[0], point[1] - last[1]) >= 0.1) drawing.points.push(point)
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'pen') penNear.value = true
  if (!props.size) return
  // A button pressed while another is held arrives as a move.
  if (!gesture && isPress(event) && event.type === 'pointermove') onPointerDown(event)
  if (!gesture) {
    // Hovering: only the eraser shows where it would act.
    if (event.pointerType === 'touch') return
    const erases = !idle.value && actionOf(event) === 'erase'
    cursor = erases ? pagePoint(event) : null
    paintCursor()
    return
  }
  if (event.pointerId !== gesture.pointer) return
  // The press is this gesture's: the viewer must not act on a button pressed during it.
  event.preventDefault()
  // The tip was lifted while a side button stays held, so no `pointerup` comes yet.
  if (!inContact(event)) {
    finish()
    return
  }
  if (gesture.kind === 'erase') {
    for (const one of coalesced(event)) eraseTo(gesture, pagePoint(one))
    cursor = gesture.last
    paintCursor()
    return
  }
  for (const one of coalesced(event)) extend(gesture, one)
  paintStroke(gesture)
}

let clearFrame = 0

/** Saves what the gesture did. Also runs if the page goes away in the middle of one. */
function finish(): void {
  const done = gesture
  if (!done) return
  stopWatchingFingers()
  gesture = null
  if (done.kind === 'erase') {
    notebook.eraseStrokes(new Map([...done.changed].map((id) => [id, done.groups.get(id)!])))
    emit('preview', null)
    return
  }
  const { tool, color, width, points } = done
  notebook.addStroke({
    id: crypto.randomUUID(),
    type: 'stroke',
    page: props.page.id,
    tool,
    color,
    width,
    points,
  })
  paintStroke(done)
  // Keep the live copy until the committed layer has drawn, so the ink never blinks.
  void nextTick(() => (clearFrame = requestAnimationFrame(() => gesture || wipe())))
}

function onPointerUp(event: PointerEvent): void {
  if (!gesture || event.pointerId !== gesture.pointer) return
  // The release has no pressure: it only tells where the stroke ended.
  if (gesture.kind === 'draw' && event.type === 'pointerup' && props.size) {
    const last = gesture.points[gesture.points.length - 1]!
    const [x, y] = pagePoint(event)
    if (Math.hypot(x - last[0], y - last[1]) >= 0.1) gesture.points.push(inkPoint(x, y, last[2]))
  }
  finish()
}

function onPointerLeave(event: PointerEvent): void {
  if (event.pointerType === 'pen') penNear.value = false
  if (gesture) return
  cursor = null
  wipe()
}

watch(
  () => [ink.tool, ink.eraserSize] as const,
  () => {
    if (gesture || !cursor) return
    if (ink.tool !== 'eraser') cursor = null
    paintCursor()
  },
)

/** Zooming resizes the canvas, which clears it. */
watch(
  () => [props.width, rotatedSize(props.size ?? [1, 1], props.page.rotation)[0]] as const,
  () => {
    if (gesture?.kind === 'draw')
      void nextTick(() => gesture?.kind === 'draw' && paintStroke(gesture))
    else {
      cursor = null
      wipe()
    }
  },
)

onBeforeUnmount(() => {
  finish()
  cancelAnimationFrame(clearFrame)
})
</script>

<template>
  <canvas
    ref="canvas"
    class="ink-layer"
    :class="{
      'ink-layer--idle': idle,
      'ink-layer--eraser': mouseAction === 'erase',
      'ink-layer--pan': mouseAction === 'pan',
      'ink-layer--touch-taken': preferences.input.touch !== 'pan',
      'ink-layer--pen-near': penNear,
    }"
    :style="{ mixBlendMode: blend }"
    data-testid="ink-layer"
    aria-hidden="true"
    @pointerdown="onPointerDown"
    @pointerenter="onPointerMove"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @lostpointercapture="onPointerUp"
    @pointerleave="onPointerLeave"
    @contextmenu.prevent
  />
</template>

<style scoped>
.ink-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: crosshair;
}

.ink-layer--eraser {
  cursor: none;
}

.ink-layer--pan {
  cursor: grab;
}

/* A finger draws, erases or is ignored: the browser must not scroll with it. */
.ink-layer--pen-near,
.ink-layer--touch-taken {
  touch-action: none;
}

/* The hand tool and Space+drag go through to the viewer. */
.ink-layer--idle {
  pointer-events: none;
}
</style>
