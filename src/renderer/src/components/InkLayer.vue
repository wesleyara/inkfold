<script setup lang="ts">
/**
 * The drawing surface of one page: captures the pen (or mouse), shows the stroke being drawn on
 * its own canvas and hands the result to the notebook when the pen is lifted. It is also the
 * eraser, previewing what is left until the gesture ends, and the lasso: it draws the selection
 * path and moves or resizes what is selected (the box itself is drawn by `SelectionOverlay`).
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
import {
  FRAME_MARGIN,
  handleDirection,
  handlePoint,
  inflate,
  moveBounds,
  rectPolygon,
  resizeBounds,
  selectionHit,
  strokeAt,
  strokeBounds,
  strokesInPolygon,
  transformStrokes,
  type Bounds,
  type Handle,
} from '@shared/lasso'
import type { NotebookPage, StrokeObject, StrokePoint } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import {
  fillOutline,
  fromPagePoint,
  pageTransform,
  rotatedSize,
  toPagePoint,
} from '@/lib/page-canvas'
import { useInkStore, type LassoMode } from '@/stores/ink'
import { useNotebookStore } from '@/stores/notebook'
import { usePreferencesStore } from '@/stores/preferences'
import { useSelectionStore } from '@/stores/selection'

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
  /** What the page's strokes look like during an eraser or move gesture; `null` when it ends. */
  preview: [strokes: StrokeObject[] | null]
}>()

const ink = useInkStore()
const preferences = usePreferencesStore()
const notebook = useNotebookStore()
const selection = useSelectionStore()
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

interface Lassoing {
  kind: 'lasso'
  pointer: number
  mode: LassoMode
  /** The path so far; the rectangle keeps only its two corners. */
  points: Point[]
  /** Whether the pointer went anywhere: if not, it is a tap. */
  moved: boolean
}

interface Transforming {
  kind: 'transform'
  pointer: number
  grab: Handle | 'move'
  start: Point
  bounds: Bounds
  strokes: readonly StrokeObject[]
  /** The strokes where the pointer has them now; `null` until it moves. */
  current: StrokeObject[] | null
}

/** How far (CSS px) a press may wander and still be a tap. */
const TAP_DISTANCE = 4
/** How close (CSS px) a press must be to a resize handle, or to a stroke when tapping. */
const GRAB_DISTANCE = { mouse: 8, other: 16 }

let gesture: Drawing | Erasing | Lassoing | Transforming | null = null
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
// Lasso

/** CSS pixels per page point. */
const pixelsPerPoint = (): number => props.width / rotatedSize(props.size!, props.page.rotation)[0]

/** A distance on screen as a distance on the page. */
const toPoints = (pixels: number): number => pixels / pixelsPerPoint()

const grabDistance = (event: PointerEvent): number =>
  toPoints(event.pointerType === 'mouse' ? GRAB_DISTANCE.mouse : GRAB_DISTANCE.other)

const selectedStrokes = (): StrokeObject[] =>
  selection.pageId === props.page.id ? props.strokes.filter((s) => selection.ids.has(s.id)) : []

/** The selection box of this page and what a pointer at `at` would grab of it. */
function grabbed(at: Point, event: PointerEvent) {
  const strokes = selectedStrokes()
  const bounds = strokeBounds(strokes)
  // What is grabbed is the frame as drawn; what moves is the ink's own box.
  const grab =
    bounds && selectionHit(inflate(bounds, toPoints(FRAME_MARGIN)), at, grabDistance(event))
  return bounds && grab ? { strokes, bounds, grab } : null
}

/** The lasso's dashed path, in the color of the canvas element. */
function paintLasso(lasso: Lassoing): void {
  const surface = prepare()
  if (!surface || lasso.points.length < 2) return
  const { ctx, scale } = surface
  const ratio = window.devicePixelRatio || 1
  const path =
    lasso.mode === 'rect' ? rectPolygon(lasso.points[0]!, lasso.points[1]!) : lasso.points
  ctx.strokeStyle = getComputedStyle(canvas.value!).color
  ctx.lineWidth = 1.5 * ratio
  ctx.setLineDash([6 * ratio, 4 * ratio])
  ctx.beginPath()
  path.forEach(([x, y], i) => ctx[i === 0 ? 'moveTo' : 'lineTo'](x * scale, y * scale))
  ctx.closePath()
  ctx.stroke()
  ctx.setLineDash([])
}

/** A press with the lasso: it grabs the selection, or starts a new one. */
function startLasso(event: PointerEvent): void {
  const at = pagePoint(event)
  blend.value = 'normal'
  const hit = grabbed(at, event)
  if (hit) {
    gesture = { kind: 'transform', pointer: event.pointerId, start: at, current: null, ...hit }
    return
  }
  selection.clear()
  gesture = {
    kind: 'lasso',
    pointer: event.pointerId,
    mode: ink.lassoMode,
    points: [at],
    moved: false,
  }
}

function extendLasso(lasso: Lassoing, event: PointerEvent): void {
  const at = pagePoint(event)
  const start = lasso.points[0]!
  lasso.moved ||= Math.hypot(at[0] - start[0], at[1] - start[1]) > toPoints(TAP_DISTANCE)
  if (lasso.mode === 'rect') lasso.points[1] = at
  else lasso.points.push(at)
}

function transformTo(transform: Transforming, event: PointerEvent): void {
  const { grab, start, bounds, strokes } = transform
  const at = pagePoint(event)
  const dx = at[0] - start[0]
  const dy = at[1] - start[1]
  // A tap on the selection leaves it where it is.
  if (!transform.current && Math.hypot(dx, dy) <= toPoints(1)) return
  // The handle moves as far as the pointer did, so it does not jump to where it was grabbed.
  const next =
    grab === 'move'
      ? moveBounds(bounds, dx, dy, props.size!)
      : resizeBounds(
          bounds,
          grab,
          [handlePoint(bounds, grab)[0] + dx, handlePoint(bounds, grab)[1] + dy],
          props.size!,
        )
  transform.current = transformStrokes(strokes, bounds, next)
  const changed = new Map(transform.current.map((s) => [s.id, s]))
  emit(
    'preview',
    props.strokes.map((s) => changed.get(s.id) ?? s),
  )
}

function finishLasso(lasso: Lassoing): void {
  wipe()
  if (ink.tool !== 'lasso') return
  let found: StrokeObject[]
  if (lasso.moved) {
    const { points, mode } = lasso
    const polygon = mode === 'rect' ? rectPolygon(points[0]!, points[1]!) : points
    found = strokesInPolygon(props.strokes, polygon)
  } else {
    const tapped = strokeAt(props.strokes, lasso.points[0]!, toPoints(GRAB_DISTANCE.mouse))
    found = tapped ? [tapped] : []
  }
  if (found.length === 0) return selection.clear()
  selection.select(
    props.page.id,
    found.map((s) => s.id),
  )
}

function finishTransform({ grab, current }: Transforming): void {
  if (!current) return
  notebook.editStrokes(
    grab === 'move' ? 'Move ink' : 'Resize ink',
    new Map(current.map((s) => [s.id, [s]])),
  )
  emit('preview', null)
}

/** What a hovering pointer would grab, which decides the cursor. */
const hovered = ref<string | null>(null)

/** The resize cursor follows the handle as it looks on screen, whatever the page rotation. */
function cursorFor(grab: Handle | 'move', bounds: Bounds): string {
  if (grab === 'move') return 'move'
  const onScreen = (p: Point): Point =>
    fromPagePoint(p, props.size!, props.page.rotation, props.width, props.height)
  const [hx, hy] = onScreen(handlePoint(bounds, grab))
  const [cx, cy] = onScreen([bounds.x + bounds.width / 2, bounds.y + bounds.height / 2])
  const [x, y] = handleDirection(grab)
  if (x !== 0 && y !== 0) return (hx - cx) * (hy - cy) > 0 ? 'nwse-resize' : 'nesw-resize'
  return Math.abs(hx - cx) > Math.abs(hy - cy) ? 'ew-resize' : 'ns-resize'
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
  if (action === 'draw' && ink.tool === 'lasso') return startLasso(event)
  // A held button may draw with its own tool, without changing the active one. `draw` never
  // resolves with the eraser or the hand active: those became `erase` and `pan`.
  // With the lasso out, a held pen or highlighter button still draws with it.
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
    const lassos = !idle.value && ink.tool === 'lasso' && actionOf(event) === 'draw'
    const hit = lassos ? grabbed(pagePoint(event), event) : null
    hovered.value = hit ? cursorFor(hit.grab, hit.bounds) : null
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
  if (gesture.kind === 'transform') return transformTo(gesture, event)
  if (gesture.kind === 'lasso') {
    for (const one of coalesced(event)) extendLasso(gesture, one)
    paintLasso(gesture)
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
  if (done.kind === 'lasso') return finishLasso(done)
  if (done.kind === 'transform') return finishTransform(done)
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
  hovered.value = null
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

/** A selection that is gone (deleted, undone) leaves no resize cursor behind. */
watch(
  () => selection.hasSelection,
  (has) => {
    if (!has) hovered.value = null
  },
)

/** Zooming resizes the canvas, which clears it. */
watch(
  () => [props.width, rotatedSize(props.size ?? [1, 1], props.page.rotation)[0]] as const,
  () => {
    if (gesture?.kind === 'draw')
      void nextTick(() => gesture?.kind === 'draw' && paintStroke(gesture))
    else if (gesture?.kind === 'lasso')
      void nextTick(() => gesture?.kind === 'lasso' && paintLasso(gesture))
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
    :style="{ mixBlendMode: blend, cursor: hovered ?? undefined }"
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
  /* The lasso path takes this color. */
  color: var(--color-accent);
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
