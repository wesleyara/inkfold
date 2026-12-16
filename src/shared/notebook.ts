/**
 * `.inkfold` notebook schema (the content of `board.json`), its validation and its migrations.
 *
 * Shared by the main process (which reads and writes the archive) and the renderer (which edits
 * the board). The written reference is `docs/file-format.md`; keep both in step.
 */

import { parseOutline, type OutlineEntry } from './outline'

/** Version written by this build. Bump it (and add a migration) on any breaking schema change. */
export const CURRENT_SCHEMA_VERSION = 2

/** Content of the archive's first entry (`mimetype`), which identifies a notebook without its name. */
export const NOTEBOOK_MIME_TYPE = 'application/x-inkfold'
export const NOTEBOOK_EXTENSION = 'inkfold'

export type PageRotation = 0 | 90 | 180 | 270

/** A PDF copied into the notebook, stored as `sources/<hash>.pdf`. */
export interface NotebookSource {
  id: string
  /** SHA-256 of the PDF bytes, lowercase hex. Also the file name inside the archive. */
  hash: string
  /** Original file name, for display. */
  name: string
  pageCount: number
  /** Table of contents of the PDF; absent until it has been read from the whole PDF. */
  outline?: OutlineEntry[]
}

/** The layer of a page that never had its layers edited, and of objects that name none. */
export const DEFAULT_LAYER_ID = 'layer-1'

/** One of a page's layers. Ids are unique within their page only. */
export interface PageLayer {
  id: string
  /** Given by the user; without one the layer shows as "Layer n". */
  name?: string
  /** Its content is not shown, printed in thumbnails or exported. */
  hidden?: boolean
  /** Its content cannot be drawn on, erased or selected. */
  locked?: boolean
}

export interface PdfPage {
  /** Bottom to top. Absent while the page only has its default layer. */
  layers?: PageLayer[]
  id: string
  type: 'pdf'
  /** Id of a `NotebookSource`. */
  source: string
  /** 1-based page number inside the source. */
  sourcePage: number
  rotation: PageRotation
}

export interface BlankPage {
  /** Bottom to top. Absent while the page only has its default layer. */
  layers?: PageLayer[]
  id: string
  type: 'blank'
  /** Background template, e.g. `plain`, `grid`, `lined`, `dotted`. */
  template: string
  /** Width and height in PDF points. */
  size: [number, number]
  rotation: PageRotation
  /** Paper color, `#rrggbb`. White when omitted. */
  background?: string
  /** Distance between pattern lines or dots in points. The template's default when omitted. */
  spacing?: number
}

export type NotebookPage = PdfPage | BlankPage

/** One pen point: x and y in page points, pressure from 0 to 1. */
export type StrokePoint = [x: number, y: number, pressure: number]

export interface StrokeObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'stroke'
  /** Id of the page the stroke is drawn on. */
  page: string
  tool: 'pen' | 'highlighter'
  /** CSS hex color, `#rrggbb` or `#rrggbbaa`. */
  color: string
  /** Base width in page points. */
  width: number
  points: StrokePoint[]
}

/** What a shape is; `points` mean different things for each (see `docs/file-format.md`). */
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'axes' | 'polygon' | 'curve'

export const SHAPE_KINDS: readonly ShapeKind[] = [
  'line',
  'arrow',
  'rect',
  'ellipse',
  'axes',
  'polygon',
  'curve',
]

export type ShapePoint = [x: number, y: number]

/** A vector shape: stroked with a round pen of constant width, never filled. */
export interface ShapeObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'shape'
  page: string
  shape: ShapeKind
  /** `#rrggbb`. */
  color: string
  /** Line width in page points. */
  width: number
  /**
   * line, arrow: start and end. rect, ellipse: two opposite corners. axes: the origin and the far
   * end of both axes. polygon, curve: the anchors, 2 or more.
   */
  points: ShapePoint[]
  /** polygon and curve only: the last anchor joins the first. */
  closed?: boolean
}

/** The standard PDF fonts, so the exported text is the text on screen. */
export type TextFont = 'sans' | 'serif' | 'mono'
export const TEXT_FONTS: readonly TextFont[] = ['sans', 'serif', 'mono']

/** A text box: the text wraps at `width`; its top left corner is at `x`, `y`. */
export interface TextObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'text'
  page: string
  x: number
  y: number
  /** Width of the box in page points. */
  width: number
  text: string
  font: TextFont
  /** Font size in page points. */
  size: number
  /** `#rrggbb`. */
  color: string
}

/** Objects the lasso can select besides strokes. */
export type MarkObject = ShapeObject | TextObject

/**
 * A region of a source PDF page placed on a page, drawn as the PDF itself (vectors, not a picture).
 * It is not a `MarkObject`: it has no color and its content comes from another page.
 */
export interface CropObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'crop'
  /** Id of the page the crop is placed on. */
  page: string
  /** Id of a `NotebookSource`, and the 1-based page of it the region is cut from. */
  source: string
  sourcePage: number
  /**
   * The region, `[x, y, width, height]` in points of the source page as a viewer shows it (crop box
   * and `/Rotate` applied, origin top left): the coordinates the ink of that page uses.
   */
  rect: [x: number, y: number, width: number, height: number]
  /** Where it lands on `page`, in points. Width and height may differ from `rect` (resized). */
  x: number
  y: number
  width: number
  height: number
}

/**
 * A box of Markdown (code, LaTeX, mermaid) placed on a page. On screen it shows the rendered
 * preview and is edited in place; the export draws it as a picture, except `formula` blocks, whose
 * LaTeX is drawn as vector paths. A Markdown page is a blank page with one `page` block.
 */
export interface MarkdownObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'markdown'
  page: string
  /** `block`: a card with paper. `formula`: no background, sized to its content, scales on resize. `page`: fills a Markdown page. */
  kind: 'block' | 'formula' | 'page'
  x: number
  y: number
  /** Width and height of the box in page points. */
  width: number
  height: number
  markdown: string
  /** Base font size in page points (the preview scales with it). */
  fontSize: number
  /** `block` only: false draws the text on the paper, without the card (default true). */
  border?: boolean
}

export const MARKDOWN_KINDS: readonly MarkdownObject['kind'][] = ['block', 'formula', 'page']

/** Objects that are a box of content placed on a page and drawn under the ink: crops and pictures. */
export type PlacedObject = CropObject | ImageObject

/** Picture formats an `ImageObject` can hold. */
export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'

export const IMAGE_MIMES: readonly ImageMime[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]

/**
 * A picture placed on a page. The bytes are not in `board.json`: they are the archive entry
 * `assets/<asset>`, shared by every image with the same hash. `x`, `y`, `width` and `height` are the
 * box as it shows on the page; `rotation` turns the picture inside it by quarter turns.
 */
export interface ImageObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: 'image'
  page: string
  /** SHA-256 of the picture bytes, lowercase hex. Also the name of the entry in `assets/`. */
  asset: string
  mime: ImageMime
  x: number
  y: number
  width: number
  height: number
  /** Clockwise quarter turns of the picture, in degrees. 0 when omitted. */
  rotation?: PageRotation
}

/**
 * Objects of kinds this build does not know yet are kept as they are, so a file edited by a
 * newer release (same schema version) does not lose them when saved again.
 */
export interface UnknownObject {
  id: string
  /** Id of a layer of `page`; the default layer when absent. */
  layer?: string
  type: string
  page: string
  [key: string]: unknown
}

export type NotebookObject =
  | StrokeObject
  | ShapeObject
  | TextObject
  | CropObject
  | MarkdownObject
  | ImageObject
  | UnknownObject

export interface NotebookTag {
  id: string
  name: string
  color: string
}

export interface Board {
  schemaVersion: number
  sources: NotebookSource[]
  pages: NotebookPage[]
  objects: NotebookObject[]
  tags: NotebookTag[]
  /** Per-notebook preferences; keys are defined by the features that use them. */
  preferences: Record<string, unknown>
}

export function createEmptyBoard(): Board {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources: [],
    pages: [],
    objects: [],
    tags: [],
    preferences: {},
  }
}

export function isStroke(object: NotebookObject): object is StrokeObject {
  return object.type === 'stroke'
}

export function isShape(object: NotebookObject): object is ShapeObject {
  return object.type === 'shape'
}

export function isText(object: NotebookObject): object is TextObject {
  return object.type === 'text'
}

export function isCrop(object: NotebookObject): object is CropObject {
  return object.type === 'crop'
}

export function isMarkdown(object: NotebookObject): object is MarkdownObject {
  return object.type === 'markdown'
}

export function isImage(object: NotebookObject): object is ImageObject {
  return object.type === 'image'
}

export function isMark(object: NotebookObject): object is MarkObject {
  return object.type === 'shape' || object.type === 'text'
}

// ---------------------------------------------------------------------------------------------
// Errors

/**
 * Why a notebook could not be opened. The renderer maps each code to a friendly message.
 * - `not-found`: the file does not exist (moved or deleted).
 * - `unreadable`: the file exists but could not be read (permissions, I/O).
 * - `corrupt`: not a valid `.inkfold` archive, or `board.json` / a source PDF is broken.
 * - `newer-version`: written by a newer Inkfold with a schema this build does not understand.
 */
export type NotebookErrorCode = 'not-found' | 'unreadable' | 'corrupt' | 'newer-version'

export class NotebookFormatError extends Error {
  constructor(
    readonly code: NotebookErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'NotebookFormatError'
  }
}

const corrupt = (message: string): NotebookFormatError =>
  new NotebookFormatError('corrupt', message)

// ---------------------------------------------------------------------------------------------
// Migrations

/** Upgrades raw `board.json` data from version `n` to `n + 1`. Must not mutate its input. */
export type Migration = (board: Record<string, unknown>) => Record<string, unknown>

/** `MIGRATIONS[n]` upgrades a version `n` board to version `n + 1`. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // 1 -> 2 added page layers. Absent `layers` / `layer` mean the single default layer, so the
  // content of a version 1 board is already on it. The bump keeps older builds, which would drop
  // the layers when saving, from opening version 2 files.
  1: (board) => ({ ...board }),
}

/** Brings raw board data up to `target`, applying each migration step in order. */
export function migrateBoard(
  raw: Record<string, unknown>,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = CURRENT_SCHEMA_VERSION,
): Record<string, unknown> {
  const version = raw['schemaVersion']
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw corrupt('board.json has no valid schemaVersion')
  }
  if (version > target) {
    throw new NotebookFormatError(
      'newer-version',
      `Notebook schema ${version} is newer than the supported ${target}`,
    )
  }
  let board = raw
  for (let v = version; v < target; v += 1) {
    const step = migrations[v]
    if (!step) throw corrupt(`No migration from schema ${v} to ${v + 1}`)
    board = { ...step(board), schemaVersion: v + 1 }
  }
  return board
}

// ---------------------------------------------------------------------------------------------
// Validation

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isRotation = (value: unknown): value is PageRotation =>
  value === 0 || value === 90 || value === 180 || value === 270

const HASH_RE = /^[0-9a-f]{64}$/
const COLOR_RE = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i

function expectArray(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw corrupt(`${where} must be an array`)
  return value
}

function expectObject(value: unknown, where: string): Json {
  if (!isObject(value)) throw corrupt(`${where} must be an object`)
  return value
}

function expectId(value: unknown, where: string, seen: Set<string>): string {
  if (!isNonEmptyString(value)) throw corrupt(`${where}.id must be a non-empty string`)
  if (seen.has(value)) throw corrupt(`${where}.id "${value}" is duplicated`)
  seen.add(value)
  return value
}

function parseSource(raw: unknown, where: string, ids: Set<string>): NotebookSource {
  const s = expectObject(raw, where)
  const id = expectId(s['id'], where, ids)
  if (typeof s['hash'] !== 'string' || !HASH_RE.test(s['hash'])) {
    throw corrupt(`${where}.hash must be a SHA-256 hex digest`)
  }
  if (typeof s['name'] !== 'string') throw corrupt(`${where}.name must be a string`)
  const pageCount = s['pageCount']
  if (!Number.isInteger(pageCount) || (pageCount as number) < 1) {
    throw corrupt(`${where}.pageCount must be a positive integer`)
  }
  return {
    id,
    hash: s['hash'],
    name: s['name'],
    pageCount: pageCount as number,
    ...(s['outline'] === undefined
      ? {}
      : { outline: parseOutline(s['outline'], pageCount as number) }),
  }
}

/**
 * The layers of a page, or `undefined` for none. Lenient: a broken entry is skipped rather than
 * making the whole notebook unreadable.
 */
function parseLayers(raw: unknown): PageLayer[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const seen = new Set<string>()
  const layers = raw.flatMap((entry): PageLayer[] => {
    if (!isObject(entry) || !isNonEmptyString(entry['id']) || seen.has(entry['id'])) return []
    seen.add(entry['id'])
    return [
      {
        id: entry['id'],
        ...(isNonEmptyString(entry['name']) ? { name: entry['name'] } : {}),
        ...(entry['hidden'] === true ? { hidden: true } : {}),
        ...(entry['locked'] === true ? { locked: true } : {}),
      },
    ]
  })
  return layers.length > 0 ? layers : undefined
}

function parsePage(
  raw: unknown,
  where: string,
  ids: Set<string>,
  sources: Map<string, NotebookSource>,
): NotebookPage {
  const p = expectObject(raw, where)
  const page = parsePageContent(p, where, ids, sources)
  const layers = parseLayers(p['layers'])
  return layers ? { ...page, layers } : page
}

function parsePageContent(
  p: Json,
  where: string,
  ids: Set<string>,
  sources: Map<string, NotebookSource>,
): NotebookPage {
  const id = expectId(p['id'], where, ids)
  const rotation = p['rotation'] ?? 0
  if (!isRotation(rotation)) throw corrupt(`${where}.rotation must be 0, 90, 180 or 270`)
  if (p['type'] === 'pdf') {
    const source = sources.get(p['source'] as string)
    if (!source) throw corrupt(`${where}.source does not match any source`)
    const sourcePage = p['sourcePage']
    if (!Number.isInteger(sourcePage) || (sourcePage as number) < 1) {
      throw corrupt(`${where}.sourcePage must be a positive integer`)
    }
    if ((sourcePage as number) > source.pageCount) {
      throw corrupt(`${where}.sourcePage is past the end of its source`)
    }
    return { id, type: 'pdf', source: source.id, sourcePage: sourcePage as number, rotation }
  }
  if (p['type'] === 'blank') {
    if (!isNonEmptyString(p['template'])) throw corrupt(`${where}.template must be a string`)
    const size = p['size']
    if (
      !Array.isArray(size) ||
      size.length !== 2 ||
      !size.every((n) => isFiniteNumber(n) && n > 0)
    ) {
      throw corrupt(`${where}.size must be [width, height] in points`)
    }
    const page: BlankPage = {
      id,
      type: 'blank',
      template: p['template'],
      size: [size[0] as number, size[1] as number],
      rotation,
    }
    if (p['background'] !== undefined) {
      if (typeof p['background'] !== 'string' || !/^#[0-9a-f]{6}$/i.test(p['background'])) {
        throw corrupt(`${where}.background must be a #rrggbb color`)
      }
      page.background = p['background']
    }
    if (p['spacing'] !== undefined) {
      if (!isFiniteNumber(p['spacing']) || p['spacing'] <= 0) {
        throw corrupt(`${where}.spacing must be a positive number`)
      }
      page.spacing = p['spacing']
    }
    return page
  }
  throw corrupt(`${where}.type must be "pdf" or "blank"`)
}

function parseStroke(o: Json, id: string, page: string, where: string): StrokeObject {
  if (o['tool'] !== 'pen' && o['tool'] !== 'highlighter') {
    throw corrupt(`${where}.tool must be "pen" or "highlighter"`)
  }
  if (typeof o['color'] !== 'string' || !COLOR_RE.test(o['color'])) {
    throw corrupt(`${where}.color must be a hex color`)
  }
  if (!isFiniteNumber(o['width']) || o['width'] <= 0) {
    throw corrupt(`${where}.width must be a positive number`)
  }
  const points = expectArray(o['points'], `${where}.points`).map((pt, i) => {
    if (!Array.isArray(pt) || pt.length !== 3 || !pt.every(isFiniteNumber)) {
      throw corrupt(`${where}.points[${i}] must be [x, y, pressure]`)
    }
    return [pt[0], pt[1], pt[2]] as StrokePoint
  })
  return { id, type: 'stroke', page, tool: o['tool'], color: o['color'], width: o['width'], points }
}

const MIN_ANCHORS: Record<ShapeKind, number> = {
  line: 2,
  arrow: 2,
  rect: 2,
  ellipse: 2,
  axes: 2,
  polygon: 2,
  curve: 2,
}

function parseShape(o: Json, id: string, page: string, where: string): ShapeObject {
  const kind = o['shape']
  if (typeof kind !== 'string' || !SHAPE_KINDS.includes(kind as ShapeKind)) {
    throw corrupt(`${where}.shape is not a known shape`)
  }
  const shape = kind as ShapeKind
  if (typeof o['color'] !== 'string' || !/^#[0-9a-f]{6}$/i.test(o['color'])) {
    throw corrupt(`${where}.color must be a #rrggbb color`)
  }
  if (!isFiniteNumber(o['width']) || o['width'] <= 0) {
    throw corrupt(`${where}.width must be a positive number`)
  }
  const points = expectArray(o['points'], `${where}.points`).map((pt, i) => {
    if (!Array.isArray(pt) || pt.length !== 2 || !pt.every(isFiniteNumber)) {
      throw corrupt(`${where}.points[${i}] must be [x, y]`)
    }
    return [pt[0], pt[1]] as ShapePoint
  })
  const exact = shape === 'polygon' || shape === 'curve' ? null : 2
  if (points.length < MIN_ANCHORS[shape] || (exact !== null && points.length !== exact)) {
    throw corrupt(`${where}.points has the wrong number of points for "${shape}"`)
  }
  const result: ShapeObject = {
    id,
    type: 'shape',
    page,
    shape,
    color: o['color'],
    width: o['width'],
    points,
  }
  if (o['closed'] !== undefined) {
    if (typeof o['closed'] !== 'boolean') throw corrupt(`${where}.closed must be a boolean`)
    if (o['closed']) result.closed = true
  }
  return result
}

function parseText(o: Json, id: string, page: string, where: string): TextObject {
  if (!isFiniteNumber(o['x']) || !isFiniteNumber(o['y'])) {
    throw corrupt(`${where}.x and ${where}.y must be numbers`)
  }
  if (!isFiniteNumber(o['width']) || o['width'] <= 0) {
    throw corrupt(`${where}.width must be a positive number`)
  }
  if (typeof o['text'] !== 'string') throw corrupt(`${where}.text must be a string`)
  if (!TEXT_FONTS.includes(o['font'] as TextFont)) {
    throw corrupt(`${where}.font must be "sans", "serif" or "mono"`)
  }
  if (!isFiniteNumber(o['size']) || o['size'] <= 0) {
    throw corrupt(`${where}.size must be a positive number`)
  }
  if (typeof o['color'] !== 'string' || !/^#[0-9a-f]{6}$/i.test(o['color'])) {
    throw corrupt(`${where}.color must be a #rrggbb color`)
  }
  return {
    id,
    type: 'text',
    page,
    x: o['x'],
    y: o['y'],
    width: o['width'],
    text: o['text'],
    font: o['font'] as TextFont,
    size: o['size'],
    color: o['color'],
  }
}

function parseCrop(
  o: Json,
  id: string,
  page: string,
  where: string,
  sources: ReadonlyMap<string, NotebookSource>,
): CropObject {
  const source = typeof o['source'] === 'string' ? sources.get(o['source']) : undefined
  if (!source) throw corrupt(`${where}.source does not match any source`)
  const sourcePage = o['sourcePage']
  if (!isFiniteNumber(sourcePage) || !Number.isInteger(sourcePage)) {
    throw corrupt(`${where}.sourcePage must be an integer`)
  }
  if (sourcePage < 1 || sourcePage > source.pageCount) {
    throw corrupt(`${where}.sourcePage is outside the source`)
  }
  const rect = o['rect']
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(isFiniteNumber)) {
    throw corrupt(`${where}.rect must be [x, y, width, height]`)
  }
  if (rect[2]! <= 0 || rect[3]! <= 0) throw corrupt(`${where}.rect must have a size`)
  if (!isFiniteNumber(o['x']) || !isFiniteNumber(o['y'])) {
    throw corrupt(`${where}.x and ${where}.y must be numbers`)
  }
  if (
    !isFiniteNumber(o['width']) ||
    o['width'] <= 0 ||
    !isFiniteNumber(o['height']) ||
    o['height'] <= 0
  ) {
    throw corrupt(`${where}.width and ${where}.height must be positive numbers`)
  }
  return {
    id,
    type: 'crop',
    page,
    source: source.id,
    sourcePage,
    rect: [rect[0]!, rect[1]!, rect[2]!, rect[3]!],
    x: o['x'],
    y: o['y'],
    width: o['width'],
    height: o['height'],
  }
}

function parseMarkdown(o: Json, id: string, page: string, where: string): MarkdownObject {
  if (!MARKDOWN_KINDS.includes(o['kind'] as MarkdownObject['kind'])) {
    throw corrupt(`${where}.kind must be "block", "formula" or "page"`)
  }
  if (!isFiniteNumber(o['x']) || !isFiniteNumber(o['y'])) {
    throw corrupt(`${where}.x and ${where}.y must be numbers`)
  }
  for (const key of ['width', 'height', 'fontSize'] as const) {
    if (!isFiniteNumber(o[key]) || o[key] <= 0) {
      throw corrupt(`${where}.${key} must be a positive number`)
    }
  }
  if (typeof o['markdown'] !== 'string') throw corrupt(`${where}.markdown must be a string`)
  if (o['border'] !== undefined && typeof o['border'] !== 'boolean') {
    throw corrupt(`${where}.border must be a boolean`)
  }
  return {
    id,
    type: 'markdown',
    page,
    kind: o['kind'] as MarkdownObject['kind'],
    x: o['x'],
    y: o['y'],
    width: o['width'] as number,
    height: o['height'] as number,
    markdown: o['markdown'],
    fontSize: o['fontSize'] as number,
    ...(o['border'] === false ? { border: false } : {}),
  }
}

function parseImage(o: Json, id: string, page: string, where: string): ImageObject {
  if (typeof o['asset'] !== 'string' || !HASH_RE.test(o['asset'])) {
    throw corrupt(`${where}.asset must be a SHA-256 hex digest`)
  }
  if (!IMAGE_MIMES.includes(o['mime'] as ImageMime)) {
    throw corrupt(`${where}.mime is not a supported picture type`)
  }
  if (!isFiniteNumber(o['x']) || !isFiniteNumber(o['y'])) {
    throw corrupt(`${where}.x and ${where}.y must be numbers`)
  }
  if (
    !isFiniteNumber(o['width']) ||
    o['width'] <= 0 ||
    !isFiniteNumber(o['height']) ||
    o['height'] <= 0
  ) {
    throw corrupt(`${where}.width and ${where}.height must be positive numbers`)
  }
  const rotation = o['rotation'] ?? 0
  if (!isRotation(rotation)) throw corrupt(`${where}.rotation must be 0, 90, 180 or 270`)
  return {
    id,
    type: 'image',
    page,
    asset: o['asset'],
    mime: o['mime'] as ImageMime,
    x: o['x'],
    y: o['y'],
    width: o['width'],
    height: o['height'],
    ...(rotation === 0 ? {} : { rotation }),
  }
}

function parseObject(
  raw: unknown,
  where: string,
  ids: Set<string>,
  pages: ReadonlyMap<string, NotebookPage>,
  sources: ReadonlyMap<string, NotebookSource>,
): NotebookObject {
  const o = expectObject(raw, where)
  const object = parseObjectContent(o, where, ids, pages, sources)
  return withKnownLayer(object, o['layer'], pages.get(object.page)!)
}

/**
 * `object` naming `layer` if its page has it. One that names no layer of its page goes to the
 * default layer, or to the bottom one when the page no longer has that.
 */
function withKnownLayer(
  object: NotebookObject,
  layer: unknown,
  page: NotebookPage,
): NotebookObject {
  const { layer: _layer, ...rest } = object
  void _layer
  const ids = page.layers?.map((l) => l.id) ?? [DEFAULT_LAYER_ID]
  if (typeof layer === 'string' && ids.includes(layer)) return { ...rest, layer } as NotebookObject
  if (ids.includes(DEFAULT_LAYER_ID)) return rest as NotebookObject
  return { ...rest, layer: ids[0]! } as NotebookObject
}

function parseObjectContent(
  o: Json,
  where: string,
  ids: Set<string>,
  pages: ReadonlyMap<string, NotebookPage>,
  sources: ReadonlyMap<string, NotebookSource>,
): NotebookObject {
  const id = expectId(o['id'], where, ids)
  if (!isNonEmptyString(o['type'])) throw corrupt(`${where}.type must be a string`)
  const page = o['page']
  if (typeof page !== 'string' || !pages.has(page)) {
    throw corrupt(`${where}.page does not match any page`)
  }
  if (o['type'] === 'stroke') return parseStroke(o, id, page, where)
  if (o['type'] === 'shape') return parseShape(o, id, page, where)
  if (o['type'] === 'text') return parseText(o, id, page, where)
  if (o['type'] === 'crop') return parseCrop(o, id, page, where, sources)
  if (o['type'] === 'markdown') return parseMarkdown(o, id, page, where)
  if (o['type'] === 'image') return parseImage(o, id, page, where)
  return { ...o, id, type: o['type'], page }
}

function parseTag(raw: unknown, where: string, ids: Set<string>): NotebookTag {
  const t = expectObject(raw, where)
  const id = expectId(t['id'], where, ids)
  if (typeof t['name'] !== 'string') throw corrupt(`${where}.name must be a string`)
  if (typeof t['color'] !== 'string' || !COLOR_RE.test(t['color'])) {
    throw corrupt(`${where}.color must be a hex color`)
  }
  return { id, name: t['name'], color: t['color'] }
}

/**
 * Validates raw `board.json` data, migrating it first if it is older than the current schema.
 * Returns a clean `Board` (unknown top-level keys dropped) or throws `NotebookFormatError`.
 */
export function parseBoard(raw: unknown): Board {
  const migrated = migrateBoard(expectObject(raw, 'board'))

  const sourceIds = new Set<string>()
  const sources = expectArray(migrated['sources'] ?? [], 'sources').map((s, i) =>
    parseSource(s, `sources[${i}]`, sourceIds),
  )
  const hashes = new Set<string>()
  for (const s of sources) {
    if (hashes.has(s.hash)) throw corrupt(`source hash ${s.hash} is duplicated`)
    hashes.add(s.hash)
  }
  const sourceById = new Map(sources.map((s) => [s.id, s]))

  const pageIds = new Set<string>()
  const pages = expectArray(migrated['pages'] ?? [], 'pages').map((p, i) =>
    parsePage(p, `pages[${i}]`, pageIds, sourceById),
  )

  const pageById = new Map(pages.map((p) => [p.id, p]))
  const objectIds = new Set<string>()
  const objects = expectArray(migrated['objects'] ?? [], 'objects').map((o, i) =>
    parseObject(o, `objects[${i}]`, objectIds, pageById, sourceById),
  )

  const tagIds = new Set<string>()
  const tags = expectArray(migrated['tags'] ?? [], 'tags').map((t, i) =>
    parseTag(t, `tags[${i}]`, tagIds),
  )

  const preferences = expectObject(migrated['preferences'] ?? {}, 'preferences')

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources,
    pages,
    objects,
    tags,
    preferences: { ...preferences },
  }
}

/** File name of a notebook path without folders or the `.inkfold` extension. */
export function notebookName(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path
  return base.replace(/\.inkfold$/i, '')
}
