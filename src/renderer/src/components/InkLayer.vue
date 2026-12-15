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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
  objectAt,
  objectsBounds,
  objectsInPolygon,
  rectPolygon,
  resizeBounds,
  selectionHit,
  transformObjects,
  type Bounds,
  type Handle,
  type Selectable,
} from '@shared/lasso'
import { cropOf, regionFromCorners } from '@shared/crop'
import { boxFromCorners } from '@shared/markdown-block'
import { dragPoints, hitsMark } from '@shared/marks'
import type {
  PlacedObject,
  MarkdownObject,
  MarkObject,
  NotebookPage,
  ShapeKind,
  ShapeObject,
  StrokeObject,
  StrokePoint,
  TextObject,
} from '@shared/notebook'
import { isOnLayer } from '@shared/page-layers'
import type { PageSize } from '@shared/page-template'
import { LINE_HEIGHT, MIN_TEXT_WIDTH } from '@shared/text'
import {
  drawMarks,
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
import { useSplineDraftStore } from '@/stores/splineDraft'
import { useMarkdownEditStore } from '@/stores/markdownEdit'
import { useTextEditStore } from '@/stores/textEdit'

const props = defineProps<{
  page: NotebookPage
  /** The page's strokes, as saved. */
  strokes: readonly StrokeObject[]
  /** The page's shapes and text boxes, as saved. */
  marks: readonly MarkObject[]
  /** The page's cropped regions, as saved. */
  crops: readonly PlacedObject[]
  /** The page's Markdown blocks, as saved. */
  blocks: readonly MarkdownObject[]
  /** Unrotated size in points; `null` while a PDF page is loading (nothing can be drawn yet). */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
  /** Space is held: the drag belongs to the viewer. */
  panning: boolean
}>()

/** What the page's ink looks like while a gesture is under way. */
export interface InkPreview {
  strokes: StrokeObject[]
  marks: MarkObject[]
  crops: PlacedObject[]
  blocks: MarkdownObject[]
}

const emit = defineEmits<{
  /** What the page looks like during an eraser or move gesture; `null` when it ends. */
  preview: [preview: InkPreview | null]
}>()

const ink = useInkStore()
const preferences = usePreferencesStore()
const notebook = useNotebookStore()
const selection = useSelectionStore()
const spline = useSplineDraftStore()
const textEdit = useTextEditStore()
const markdownEdit = useMarkdownEditStore()
const canvas = ref<HTMLCanvasElement | null>(null)

/** The layer this page is drawn on; `null` while it is hidden or locked. */
const layer = computed(() => notebook.writableLayer(props.page.id))

/** The objects of `list` that can be changed: those of the active layer. */
function editable<T extends Selectable>(list: readonly T[]): T[] {
  const id = layer.value
  return id ? list.filter((o) => isOnLayer(props.page, o, id)) : []
}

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
  /** Shapes and text boxes the eraser touched; they go whole. */
  removed: Set<string>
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
  objects: readonly Selectable[]
  /** The objects where the pointer has them now; `null` until it moves. */
  current: Selectable[] | null
}

/** A shape being dragged out: line, arrow, rectangle, ellipse or axes. */
interface Shaping {
  kind: 'shape'
  pointer: number
  shape: ShapeKind
  start: Point
  end: Point
  constrain: boolean
  color: string
  width: number
}

/** A press that places (and may drag) an anchor of the polygon or curve being made. */
interface Anchoring {
  kind: 'anchor'
  pointer: number
}

/** The width of a new text box, dragged out. */
interface Boxing {
  kind: 'textbox'
  pointer: number
  start: Point
  end: Point
}

/** A region of a PDF page being dragged out with the crop tool. */
interface Cropping {
  kind: 'crop'
  pointer: number
  start: Point
  end: Point
}

/** A block being dragged out with the Markdown tool. */
interface Blocking {
  kind: 'block'
  pointer: number
  start: Point
  end: Point
}

/** Two presses on one block this close in time (ms) are a double click. */
const DOUBLE_PRESS_MS = 450
/** Size of the block a plain click with the Markdown tool makes, in points. */
const DEFAULT_BLOCK_SIZE = [240, 120] as const
let lastBlockTap: { id: string; at: number } | null = null

/**
 * A tap (a press that did not move) on a Markdown block. Two in a row open it for editing; a press
 * that goes on to drag is a move or a resize and never gets here.
 */
function tappedBlock(block: MarkdownObject): boolean {
  const now = performance.now()
  if (lastBlockTap?.id === block.id && now - lastBlockTap.at < DOUBLE_PRESS_MS) {
    lastBlockTap = null
    markdownEdit.edit(block)
    return true
  }
  lastBlockTap = { id: block.id, at: now }
  return false
}

/** How far (CSS px) a press may wander and still be a tap. */
const TAP_DISTANCE = 4
/** How close (CSS px) a press must be to a resize handle, or to a stroke when tapping. */
const GRAB_DISTANCE = { mouse: 8, other: 16 }

let gesture:
  | Drawing
  | Erasing
  | Lassoing
  | Transforming
  | Shaping
  | Anchoring
  | Boxing
  | Cropping
  | Blocking
  | null = null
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

/** Everything the lasso can pick on this page, the last drawn on top. */
const selectables = (): Selectable[] => [
  // Underneath what is written on them, so a tap on ink over a block takes the ink. A Markdown
  // page's block covers the whole sheet: it is edited, never selected.
  ...editable(props.blocks).filter((block) => block.kind !== 'page'),
  ...editable(props.crops),
  ...editable(props.strokes),
  ...editable(props.marks),
]

const selectedObjects = (): Selectable[] =>
  selection.pageId === props.page.id ? selectables().filter((s) => selection.ids.has(s.id)) : []

/** The page as it looks with `objects` in place of their saved versions. */
function previewOf(objects: readonly Selectable[]): InkPreview {
  const changed = new Map(objects.map((o) => [o.id, o]))
  const swap = <T extends Selectable>(list: readonly T[]): T[] =>
    list.map((o) => (changed.get(o.id) as T | undefined) ?? o)
  return {
    strokes: swap(props.strokes),
    marks: swap(props.marks),
    crops: swap(props.crops),
    blocks: swap(props.blocks),
  }
}

/** The selection box of this page and what a pointer at `at` would grab of it. */
function grabbed(at: Point, event: PointerEvent) {
  const objects = selectedObjects()
  const bounds = objectsBounds(objects)
  // What is grabbed is the frame as drawn; what moves is the ink's own box.
  const grab =
    bounds && selectionHit(inflate(bounds, toPoints(FRAME_MARGIN)), at, grabDistance(event))
  return bounds && grab ? { objects, bounds, grab } : null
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
  const moving = ink.tool === 'move'
  const at = pagePoint(event)
  blend.value = 'normal'
  let hit = grabbed(at, event)
  // The move tool, like Figma: pressing an object selects it and the same drag moves it.
  if (!hit && moving) {
    const under = objectAt(selectables(), at, grabDistance(event))
    if (under) {
      selection.select(props.page.id, [under.id])
      hit = grabbed(at, event)
    }
  }
  if (hit) {
    gesture = { kind: 'transform', pointer: event.pointerId, start: at, current: null, ...hit }
    return
  }
  selection.clear()
  gesture = {
    kind: 'lasso',
    pointer: event.pointerId,
    mode: moving ? 'rect' : ink.lassoMode,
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
  const { grab, start, bounds, objects } = transform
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
  transform.current = transformObjects(objects, bounds, next)
  emit('preview', previewOf(transform.current))
}

function finishLasso(lasso: Lassoing): void {
  wipe()
  if (ink.tool !== 'lasso' && ink.tool !== 'move') return
  let found: Selectable[]
  if (lasso.moved) {
    const { points, mode } = lasso
    const polygon = mode === 'rect' ? rectPolygon(points[0]!, points[1]!) : points
    found = objectsInPolygon(selectables(), polygon)
  } else {
    const at = lasso.points[0]!
    const tapped = objectAt(selectables(), at, toPoints(GRAB_DISTANCE.mouse))
    // A Markdown page's block is not selectable, but two taps on it still edit it.
    const block =
      tapped?.type === 'markdown' ? tapped : tapped ? null : objectAt(editable(props.blocks), at, 0)
    if (block && tappedBlock(block)) return
    found = tapped ? [tapped] : []
  }
  if (found.length === 0) return selection.clear()
  selection.select(
    props.page.id,
    found.map((s) => s.id),
  )
}

function finishTransform({ grab, current, objects }: Transforming): void {
  if (!current) {
    const only = objects.length === 1 ? objects[0]! : null
    if (grab === 'move' && only?.type === 'markdown') tappedBlock(only)
    return
  }
  notebook.editStrokes(
    grab === 'move' ? 'Move ink' : 'Resize ink',
    new Map(current.map((s) => [s.id, [s]])),
  )
  emit('preview', null)
}

// ---------------------------------------------------------------------------------------------
// Shapes

/** The shape as it is now, for drawing it on the live canvas. */
function shapeOf(shaping: Shaping): ShapeObject {
  const { shape, start, end, constrain, color, width } = shaping
  return {
    id: 'live',
    type: 'shape',
    page: props.page.id,
    shape,
    color,
    width,
    points: dragPoints(shape, start, end, constrain),
  }
}

function paintShape(shaping: Shaping): void {
  const surface = prepare()
  if (surface) drawMarks(surface.ctx, [shapeOf(shaping)], surface.scale)
}

/** The polygon or curve being placed, with a line to where the pointer is and a dot per anchor. */
function paintSpline(hover?: Point | null): void {
  const draft = spline.draft
  const surface = draft && draft.page === props.page.id ? prepare() : null
  if (!draft || !surface) return wipe()
  const { ctx, scale } = surface
  const points = hover ? [...draft.points, [hover[0], hover[1]] as [number, number]] : draft.points
  if (points.length >= 2) {
    drawMarks(
      ctx,
      [
        {
          id: 'live',
          type: 'shape',
          page: draft.page,
          shape: draft.smooth ? 'curve' : 'polygon',
          color: draft.color,
          width: draft.width,
          points,
        },
      ],
      scale,
    )
  }
  const ratio = window.devicePixelRatio || 1
  ctx.lineWidth = 1.5 * ratio
  ctx.strokeStyle = getComputedStyle(canvas.value!).color
  ctx.fillStyle = '#ffffff'
  draft.points.forEach(([x, y], i) => {
    ctx.beginPath()
    ctx.arc(
      x * scale,
      y * scale,
      (i === draft.points.length - 1 ? 4.5 : 3.5) * ratio,
      0,
      Math.PI * 2,
    )
    ctx.fill()
    ctx.stroke()
  })
}

function startShape(event: PointerEvent): void {
  const at = pagePoint(event)
  blend.value = 'normal'
  if (ink.shape === 'polygon' || ink.shape === 'curve') return startAnchor(event, at)
  gesture = {
    kind: 'shape',
    pointer: event.pointerId,
    shape: ink.shape,
    start: at,
    end: at,
    constrain: event.shiftKey,
    color: ink.shapeStyle.color,
    width: ink.shapeStyle.width,
  }
}

/**
 * A press of the polygon or curve tool: it adds an anchor (which the pointer can still drag until
 * it is lifted). Pressing the first anchor closes the shape, pressing the last one finishes it.
 */
function startAnchor(event: PointerEvent, at: Point): void {
  if (spline.draft && spline.draft.page !== props.page.id) spline.commit()
  const draft = spline.draft
  if (!draft) {
    spline.start(props.page.id, at)
  } else {
    const near = (p: readonly number[]): boolean =>
      Math.hypot(at[0] - p[0]!, at[1] - p[1]!) <= toPoints(GRAB_DISTANCE.mouse)
    const last = draft.points[draft.points.length - 1]!
    if (draft.points.length >= 3 && near(draft.points[0]!)) {
      spline.commit(true)
      return paintSpline()
    }
    if (near(last)) {
      if (draft.points.length >= 2) {
        spline.commit()
        return paintSpline()
      }
    } else {
      spline.add(at)
    }
  }
  gesture = { kind: 'anchor', pointer: event.pointerId }
  paintSpline()
}

/** Keys that edit the last anchor while a polygon or curve is being placed. */
function onSplineKey(event: KeyboardEvent): void {
  const draft = spline.draft
  if (!draft || draft.page !== props.page.id || event.ctrlKey || event.metaKey) return
  const step = event.shiftKey ? 10 : 1
  const last = draft.points[draft.points.length - 1]!
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const move = moves[event.key]
  if (move) spline.moveLast([last[0] + move[0], last[1] + move[1]])
  else if (event.key === 'Backspace') spline.removeLast()
  else if (event.key === 'Enter') spline.commit()
  else if (event.key === 'Escape') spline.cancel()
  else return
  // Taken: the page must not scroll and no other shortcut may act on the key.
  event.preventDefault()
  event.stopPropagation()
}

// ---------------------------------------------------------------------------------------------
// Text boxes

/** The width a text box gets when it is clicked rather than dragged out, in points. */
const DEFAULT_TEXT_WIDTH = 220

function paintTextBox(boxing: Boxing): void {
  const surface = prepare()
  if (!surface) return
  const { ctx, scale } = surface
  const ratio = window.devicePixelRatio || 1
  ctx.strokeStyle = getComputedStyle(canvas.value!).color
  ctx.lineWidth = 1.5 * ratio
  ctx.setLineDash([6 * ratio, 4 * ratio])
  const x = Math.min(boxing.start[0], boxing.end[0])
  const width = Math.abs(boxing.end[0] - boxing.start[0])
  ctx.strokeRect(
    x * scale,
    boxing.start[1] * scale,
    width * scale,
    ink.textStyle.size * LINE_HEIGHT * scale,
  )
  ctx.setLineDash([])
}

/** Opens the editor on an existing text box, or on a new one at `x`, `y` with `width`. */
function editText(existing: TextObject | null, x: number, y: number, width: number): void {
  const { font, size, color } = ink.textStyle
  textEdit.begin(
    existing
      ? { ...existing, id: existing.id }
      : { id: null, page: props.page.id, x, y, width, text: '', font, size, color },
  )
}

function startText(event: PointerEvent): void {
  const at = pagePoint(event)
  blend.value = 'normal'
  const texts = editable(props.marks).filter((m): m is TextObject => m.type === 'text')
  const hit = objectAt(texts, at, toPoints(GRAB_DISTANCE.mouse))
  if (hit) return editText(hit, hit.x, hit.y, hit.width)
  gesture = { kind: 'textbox', pointer: event.pointerId, start: at, end: at }
}

/** A press with the crop tool: the region is dragged out; only PDF pages can be cropped. */
function startCrop(event: PointerEvent): void {
  if (props.page.type !== 'pdf') return
  const at = pagePoint(event)
  blend.value = 'normal'
  gesture = { kind: 'crop', pointer: event.pointerId, start: at, end: at }
}

/** The region being dragged out, with a veil over the rest of the page. */
function paintCrop({ start, end }: Cropping): void {
  const surface = prepare()
  if (!surface || !props.size) return
  const { ctx, scale } = surface
  const [x0, y0] = [Math.min(start[0], end[0]) * scale, Math.min(start[1], end[1]) * scale]
  const [w, h] = [Math.abs(end[0] - start[0]) * scale, Math.abs(end[1] - start[1]) * scale]
  const ratio = window.devicePixelRatio || 1
  const color = getComputedStyle(canvas.value!).color
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.fillRect(0, 0, props.size[0] * scale, props.size[1] * scale)
  ctx.clearRect(x0, y0, w, h)
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5 * ratio
  ctx.setLineDash([6 * ratio, 4 * ratio])
  ctx.strokeRect(x0, y0, w, h)
  ctx.setLineDash([])
}

/** Takes the region as a crop on the clipboard, ready to paste on any page. */
function finishCrop({ start, end }: Cropping): void {
  wipe()
  if (ink.tool !== 'crop' || props.page.type !== 'pdf' || !props.size) return
  const rect = regionFromCorners(start, end, props.size)
  if (!rect) return
  selection.copyCrop(
    cropOf(props.page.source, props.page.sourcePage, rect, props.page.id, crypto.randomUUID()),
    props.page,
  )
}

/** A press with the Markdown tool: it edits the block under it, or drags out a new one. */
function startBlock(event: PointerEvent): void {
  const at = pagePoint(event)
  blend.value = 'normal'
  const hit = objectAt(editable(props.blocks), at, toPoints(GRAB_DISTANCE.mouse))
  if (hit) return markdownEdit.edit(hit)
  gesture = { kind: 'block', pointer: event.pointerId, start: at, end: at }
}

/** The box being dragged out, as a dashed rectangle. */
function paintBlock({ start, end }: Blocking): void {
  const surface = prepare()
  if (!surface) return
  const { ctx, scale } = surface
  const ratio = window.devicePixelRatio || 1
  ctx.strokeStyle = getComputedStyle(canvas.value!).color
  ctx.lineWidth = 1.5 * ratio
  ctx.setLineDash([6 * ratio, 4 * ratio])
  ctx.strokeRect(
    Math.min(start[0], end[0]) * scale,
    Math.min(start[1], end[1]) * scale,
    Math.abs(end[0] - start[0]) * scale,
    Math.abs(end[1] - start[1]) * scale,
  )
  ctx.setLineDash([])
}

/** The dragged box becomes a block open for typing; a plain click makes a default-sized one. */
function finishBlock({ start, end }: Blocking): void {
  wipe()
  if (ink.tool !== 'block' || !props.size) return
  const [pageWidth, pageHeight] = props.size
  let box = boxFromCorners(start, end, props.size)
  if (!box) {
    const width = Math.min(DEFAULT_BLOCK_SIZE[0], pageWidth)
    const height = Math.min(DEFAULT_BLOCK_SIZE[1], pageHeight)
    box = {
      x: Math.min(Math.max(start[0], 0), pageWidth - width),
      y: Math.min(Math.max(start[1], 0), pageHeight - height),
      width,
      height,
    }
  }
  markdownEdit.create(props.page.id, 'block', box)
}

function finishTextBox({ start, end }: Boxing): void {
  wipe()
  if (ink.tool !== 'text' || !props.size) return
  const [pageWidth, pageHeight] = props.size
  const dragged = Math.abs(end[0] - start[0]) >= toPoints(TAP_DISTANCE * 3)
  const width = Math.min(
    Math.max(dragged ? Math.abs(end[0] - start[0]) : DEFAULT_TEXT_WIDTH, MIN_TEXT_WIDTH),
    pageWidth,
  )
  const x = Math.min(
    Math.max(dragged ? Math.min(start[0], end[0]) : start[0], 0),
    pageWidth - width,
  )
  const lineHeight = ink.textStyle.size * LINE_HEIGHT
  const y = Math.min(Math.max(start[1] - lineHeight / 2, 0), Math.max(pageHeight - lineHeight, 0))
  editText(null, Number(x.toFixed(2)), Number(y.toFixed(2)), Number(width.toFixed(2)))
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
  for (const mark of editable(props.marks)) {
    if (erasing.removed.has(mark.id) || !hitsMark(mark, from, to, erasing.radius)) continue
    erasing.removed.add(mark.id)
    changed = true
  }
  if (changed) {
    emit('preview', {
      strokes: props.strokes.flatMap((s) => erasing.groups.get(s.id) ?? [s]),
      marks: props.marks.filter((m) => !erasing.removed.has(m.id)),
      crops: [...props.crops],
      blocks: [...props.blocks],
    })
  }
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
  // A hidden or locked layer takes no ink; only the crop tool, which just copies, still works.
  if (!layer.value && !(action === 'draw' && ink.tool === 'crop')) {
    event.preventDefault()
    return
  }
  // Tells the viewer the press is taken; it also stops text selection and the focus change.
  event.preventDefault()
  const el = canvas.value!
  el.setPointerCapture(event.pointerId)
  el.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
  if (event.pointerType === 'touch') window.addEventListener('pointerdown', onSecondFinger, true)
  if (action === 'draw' && (ink.tool === 'lasso' || ink.tool === 'move')) return startLasso(event)
  if (action === 'draw' && ink.tool === 'shape') return startShape(event)
  if (action === 'draw' && ink.tool === 'text') return startText(event)
  if (action === 'draw' && ink.tool === 'crop') return startCrop(event)
  if (action === 'draw' && ink.tool === 'block') return startBlock(event)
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
      groups: new Map(editable(props.strokes).map((s) => [s.id, [s]])),
      changed: new Set(),
      removed: new Set(),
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
    if (spline.draft?.page === props.page.id && !idle.value && ink.tool === 'shape') {
      paintSpline(pagePoint(event))
      return
    }
    paintCursor()
    const lassos =
      !idle.value && (ink.tool === 'lasso' || ink.tool === 'move') && actionOf(event) === 'draw'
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
  if (gesture.kind === 'shape') {
    gesture.end = pagePoint(event)
    gesture.constrain = event.shiftKey
    paintShape(gesture)
    return
  }
  if (gesture.kind === 'anchor') {
    spline.moveLast(pagePoint(event))
    return
  }
  if (gesture.kind === 'textbox') {
    gesture.end = pagePoint(event)
    paintTextBox(gesture)
    return
  }
  if (gesture.kind === 'crop') {
    gesture.end = pagePoint(event)
    paintCrop(gesture)
    return
  }
  if (gesture.kind === 'block') {
    gesture.end = pagePoint(event)
    paintBlock(gesture)
    return
  }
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
    notebook.eraseStrokes(
      new Map<string, readonly StrokeObject[]>([
        ...[...done.changed].map((id) => [id, done.groups.get(id)!] as const),
        ...[...done.removed].map((id) => [id, []] as const),
      ]),
    )
    emit('preview', null)
    return
  }
  if (done.kind === 'lasso') return finishLasso(done)
  if (done.kind === 'transform') return finishTransform(done)
  if (done.kind === 'anchor') return
  if (done.kind === 'textbox') return finishTextBox(done)
  if (done.kind === 'crop') return finishCrop(done)
  if (done.kind === 'block') return finishBlock(done)
  if (done.kind === 'shape') {
    const shape = shapeOf(done)
    const [a, b] = shape.points
    if (Math.hypot(b![0] - a![0], b![1] - a![1]) >= 1) {
      notebook.addStrokes('Draw shape', [{ ...shape, id: crypto.randomUUID() }])
      paintShape(done)
      void nextTick(() => (clearFrame = requestAnimationFrame(() => gesture || wipe())))
    } else {
      wipe()
    }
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
    else if (gesture?.kind === 'shape')
      void nextTick(() => gesture?.kind === 'shape' && paintShape(gesture))
    else if (gesture?.kind === 'crop')
      void nextTick(() => gesture?.kind === 'crop' && paintCrop(gesture))
    else if (gesture?.kind === 'block')
      void nextTick(() => gesture?.kind === 'block' && paintBlock(gesture))
    else if (spline.draft?.page === props.page.id) void nextTick(() => paintSpline())
    else {
      cursor = null
      wipe()
    }
  },
)

/** The polygon or curve in progress is drawn here; when it ends the canvas is cleared. */
watch(
  () => spline.draft,
  (draft) => {
    if (draft?.page === props.page.id) paintSpline()
    else if (!gesture) wipe()
  },
)

onMounted(() => window.addEventListener('keydown', onSplineKey, true))

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onSplineKey, true)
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
      'ink-layer--move': ink.tool === 'move' && mouseAction === 'draw',
      'ink-layer--blocked': !layer && ink.tool !== 'crop' && mouseAction !== 'pan',
      'ink-layer--text': (ink.tool === 'text' || ink.tool === 'block') && mouseAction === 'draw',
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

.ink-layer--blocked {
  cursor: not-allowed;
}

.ink-layer--pan {
  cursor: grab;
}

.ink-layer--move {
  cursor: default;
}

.ink-layer--text {
  cursor: text;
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
