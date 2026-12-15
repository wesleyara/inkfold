/**
 * Builds the exported PDF of a notebook: the pages in notebook order, copied from their sources
 * (or generated for blank pages), with the ink drawn on top as vector paths.
 */

import {
  appendBezierCurve,
  beginText,
  closePath,
  concatTransformationMatrix,
  degrees,
  drawObject,
  endText,
  fill,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNull,
  popGraphicsState,
  pushGraphicsState,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  showText,
  stroke,
  type PDFEmbeddedPage,
  type PDFFont,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'
import { compose, cropEmbedBox, cropMatrix } from './crop'
import { imageDrawer, type ImageRasterizer } from './image-export'
import { markdownDrawer, type MarkdownRenderer } from './markdown-export'
import { highlighterBlend, outlinePath, strokeOutline, type Point } from './ink'
import { shapePath } from './marks'
import {
  isCrop,
  isImage,
  isMark,
  isMarkdown,
  isStroke,
  type BlankPage,
  type Board,
  type CropObject,
  type ImageObject,
  type MarkdownObject,
  type MarkObject,
  type NotebookObject,
  type NotebookPage,
  type ShapeObject,
  type StrokeObject,
  type TextFont,
  type TextObject,
} from './notebook'
import { shownObjects } from './page-layers'
import { lineBaseline, textLayout } from './text'
import { loadTextMetrics, pdfText, STANDARD_FONT_NAMES } from './text-metrics'
import { parseHex } from './page-template'
import { attachLinks, detachLinks } from './pdf-links'
import { dropUnusedXObjects } from './pdf-resources'
import { drawTemplateOnPdfPage } from './page-template-pdf'

export interface ExportOptions {
  /** 1-based positions in the notebook, or `null` for every page. */
  pages: number[] | null
  /** False leaves the ink out: only the assembled pages. */
  annotations: boolean
  /** Also export what is on hidden page layers. */
  hiddenLayers?: boolean
}

export type ExportProgress =
  { stage: 'pages'; done: number; total: number } | { stage: 'saving'; total: number }

/** A source page (or a region of it) drawn by pdf.js, as a JPEG. */
export interface RasterImage {
  jpeg: Uint8Array
  /** Size in view points (the page as pdf.js shows it), not in pixels. */
  width: number
  height: number
}

/**
 * Draws pages of sources `pdf-lib` cannot copy (owner-password PDFs, files only pdf.js reads).
 * The export embeds the picture instead; the ink stays vector on top.
 */
export interface SourceRasterizer {
  page(source: { hash: string; name: string }, pageNumber: number): Promise<RasterImage>
  /** `rect` is `[x, y, width, height]` in view points of the page. */
  region(
    source: { hash: string; name: string },
    pageNumber: number,
    rect: readonly [number, number, number, number],
  ): Promise<RasterImage>
  dispose?(): void | Promise<void>
}

export interface ExportInput {
  board: Board
  /** Source PDF bytes keyed by SHA-256 hash. */
  sources: Record<string, Uint8Array>
  options: ExportOptions
  onProgress?: (progress: ExportProgress) => void
  signal?: AbortSignal
  /** Draws Markdown blocks; without it they are left out. */
  markdown?: MarkdownRenderer
  /** Picture bytes keyed by SHA-256 hash, for the board's image objects. */
  assets?: Record<string, Uint8Array>
  /** Turns WebP and SVG pictures into PNG; without it they fail the export. */
  rasterize?: ImageRasterizer
  /** Without it, a source that cannot be copied fails the export. */
  rasterizer?: SourceRasterizer
}

/**
 * - `protected`: a source PDF is encrypted (owner password), so its pages cannot be copied.
 * - `source`: a source PDF is missing or cannot be read.
 * - `empty`: no page was selected.
 */
export type ExportErrorCode = 'protected' | 'source' | 'empty'

export class ExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    /** File name of the source at fault, when there is one. */
    readonly source = '',
  ) {
    super(`Export failed: ${code} ${source}`.trim())
    this.name = 'ExportError'
  }
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number]

/**
 * Maps ink coordinates to PDF user space. Ink lives in the page as a viewer shows it before the
 * user's rotation: origin top left, y down, clipped to `box` and turned by the page's own
 * `/Rotate`. `unit` is the page's UserUnit.
 */
export function inkMatrix(box: Box, rotate: number, unit = 1): Matrix {
  const k = 1 / unit
  switch (((rotate % 360) + 360) % 360) {
    case 90:
      return [0, k, k, 0, box.x0, box.y0]
    case 180:
      return [-k, 0, 0, k, box.x1, box.y0]
    case 270:
      return [0, -k, -k, 0, box.x1, box.y1]
    default:
      return [k, 0, 0, -k, box.x0, box.y1]
  }
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const toBox = ({ x, y, width, height }: Rect): Box => ({
  x0: Math.min(x, x + width),
  y0: Math.min(y, y + height),
  x1: Math.max(x, x + width),
  y1: Math.max(y, y + height),
})

/** What viewers show of a page: the crop box inside the media box. */
export function visibleBox(media: Rect, crop: Rect): Box {
  const m = toBox(media)
  const c = toBox(crop)
  const box = {
    x0: Math.max(m.x0, c.x0),
    y0: Math.max(m.y0, c.y0),
    x1: Math.min(m.x1, c.x1),
    y1: Math.min(m.y1, c.y1),
  }
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : m
}

const rightAngle = (angle: number): number => (angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0)

/** Lets the UI paint and a cancel click arrive between two pages. */
const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * A path coordinate to 0.01 pt, the precision ink is saved with: finer digits are invisible and
 * would be most of the bytes of an inked PDF.
 */
const coordinate = (value: number): number => Math.round(value * 100) / 100

/** Fill operators of one stroke, in ink coordinates. */
function strokeOperators(outline: readonly Point[]): PDFOperator[] {
  const path = outlinePath(outline)
  if (!path) return []
  let [x, y] = path.start
  const operators = [moveTo(coordinate(x), coordinate(y))]
  for (const { control, end } of path.curves) {
    // PDF has only cubic curves: the same quadratic, with its two control points.
    operators.push(
      appendBezierCurve(
        coordinate(x + (2 / 3) * (control[0] - x)),
        coordinate(y + (2 / 3) * (control[1] - y)),
        coordinate(end[0] + (2 / 3) * (control[0] - end[0])),
        coordinate(end[1] + (2 / 3) * (control[1] - end[1])),
        coordinate(end[0]),
        coordinate(end[1]),
      ),
    )
    ;[x, y] = end
  }
  operators.push(closePath(), fill())
  return operators
}

/** Stroke operators of one shape, in ink coordinates. */
function shapeOperators(shape: ShapeObject): PDFOperator[] {
  const [r, g, b] = parseHex(shape.color) ?? [0, 0, 0]
  const operators: PDFOperator[] = [
    pushGraphicsState(),
    setStrokingRgbColor(r / 255, g / 255, b / 255),
    setLineWidth(coordinate(shape.width)),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
  ]
  for (const command of shapePath(shape)) {
    if (command[0] === 'M') {
      operators.push(moveTo(coordinate(command[1]), coordinate(command[2])))
    } else if (command[0] === 'L') {
      operators.push(lineTo(coordinate(command[1]), coordinate(command[2])))
    } else if (command[0] === 'C') {
      const [, x1, y1, x2, y2, x3, y3] = command
      operators.push(
        appendBezierCurve(
          coordinate(x1),
          coordinate(y1),
          coordinate(x2),
          coordinate(y2),
          coordinate(x3),
          coordinate(y3),
        ),
      )
    } else {
      operators.push(closePath())
    }
  }
  operators.push(stroke(), popGraphicsState())
  return operators
}

/** Fonts of the output document, embedded the first time a page uses them. */
interface FontPool {
  get(name: TextFont): Promise<{ font: PDFFont; chars: Set<number> }>
}

function fontPool(target: PDFDocument): FontPool {
  const fonts = new Map<TextFont, { font: PDFFont; chars: Set<number> }>()
  return {
    async get(name) {
      let entry = fonts.get(name)
      if (!entry) {
        const font = await target.embedFont(STANDARD_FONT_NAMES[name])
        entry = { font, chars: new Set(font.getCharacterSet()) }
        fonts.set(name, entry)
      }
      return entry
    },
  }
}

/** Text operators of one text box, in ink coordinates (y grows down, so the text matrix flips). */
function textOperators(
  page: PDFPage,
  text: TextObject,
  font: PDFFont,
  chars: ReadonlySet<number>,
): PDFOperator[] {
  const { lines } = textLayout(text)
  const [r, g, b] = parseHex(text.color) ?? [0, 0, 0]
  const key = page.node.newFontDictionary(font.name, font.ref)
  const operators: PDFOperator[] = [
    pushGraphicsState(),
    setFillingRgbColor(r / 255, g / 255, b / 255),
    beginText(),
    setFontAndSize(key, text.size),
  ]
  lines.forEach((line, index) => {
    const shown = pdfText(line, chars)
    if (shown.trim() === '') return
    operators.push(
      setTextMatrix(1, 0, 0, -1, coordinate(text.x), coordinate(lineBaseline(text, index))),
      showText(font.encodeText(shown)),
    )
  })
  operators.push(endText(), popGraphicsState())
  return operators
}

/** Draws the shapes and text boxes of one page on top of its strokes. */
async function drawMarksOnPdfPage(
  page: PDFPage,
  marks: readonly MarkObject[],
  matrix: Matrix,
  fonts: FontPool,
): Promise<void> {
  const operators: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(...matrix)]
  for (const mark of marks) {
    if (mark.type === 'shape') {
      operators.push(...shapeOperators(mark))
    } else if (mark.text.trim() !== '') {
      const { font, chars } = await fonts.get(mark.font)
      operators.push(...textOperators(page, mark, font, chars))
    }
  }
  operators.push(popGraphicsState())
  page.pushOperators(...operators)
}

/** What the crops of an export need of a source page: its place on the page and its form. */
interface CropSource {
  page: PDFPage
  /** `inkMatrix` of the source page: view points to PDF user space. */
  ink: Matrix
}

/**
 * Draws crops: the region of a source page embedded as a form XObject (the page's own vectors,
 * clipped to the region), so it stays sharp at any zoom. Equal regions share one form.
 */
function cropDrawer(
  target: PDFDocument,
  { board, sources, rasterizer }: ExportInput,
  /** Ids of the sources that go out as pictures; a crop may add one no page uses. */
  pictured: Set<string>,
) {
  const documents = new Map<string, Promise<PDFDocument>>()
  const pages = new Map<string, CropSource>()
  const forms = new Map<string, PDFEmbeddedPage>()

  const sourcePage = async (crop: CropObject): Promise<CropSource> => {
    const source = board.sources.find((s) => s.id === crop.source)
    const bytes = source && sources[source.hash]
    if (!source || !bytes) throw new ExportError('source', source?.name)
    const key = `${source.hash}:${crop.sourcePage}`
    const known = pages.get(key)
    if (known) return known
    let document = documents.get(source.hash)
    if (!document) {
      document = loadSource(bytes, source.name)
      documents.set(source.hash, document)
    }
    const page = (await document).getPages()[crop.sourcePage - 1]
    if (!page) throw new ExportError('source', source.name)
    const box = visibleBox(page.getMediaBox(), page.getCropBox())
    const unit = Number(page.node.lookup(PDFName.of('UserUnit'))?.toString() ?? 1) || 1
    const found = { page, ink: inkMatrix(box, rightAngle(page.getRotation().angle), unit) }
    pages.set(key, found)
    return found
  }

  const pictures = new Map<string, PDFImage>()

  /** A crop of a source that cannot be copied: the region as a picture over the same box. */
  const pictureOperators = async (
    page: PDFPage,
    crop: CropObject,
    targetInk: Matrix,
  ): Promise<PDFOperator[]> => {
    const source = board.sources.find((s) => s.id === crop.source)
    const bytes = source && sources[source.hash]
    if (!source || !bytes || !rasterizer) throw new ExportError('source', source?.name)
    const key = JSON.stringify([crop.source, crop.sourcePage, crop.rect])
    let image = pictures.get(key)
    if (!image) {
      const raster = await rasterizer.region(source, crop.sourcePage, crop.rect)
      image = await target.embedJpg(raster.jpeg)
      pictures.set(key, image)
    }
    const name = page.node.newXObject('Crop', image.ref)
    // The image is a unit square, y up; ink is y down.
    const place: Matrix = [crop.width, 0, 0, -crop.height, crop.x, crop.y + crop.height]
    return [
      pushGraphicsState(),
      concatTransformationMatrix(...compose(place, targetInk)),
      drawObject(name),
      popGraphicsState(),
    ]
  }

  return async (page: PDFPage, crops: readonly CropObject[], targetInk: Matrix): Promise<void> => {
    const operators: PDFOperator[] = []
    for (const crop of crops) {
      if (pictured.has(crop.source)) {
        operators.push(...(await pictureOperators(page, crop, targetInk)))
        continue
      }
      let from: CropSource
      try {
        from = await sourcePage(crop)
      } catch (error) {
        if (!rasterizer || !(error instanceof ExportError)) throw error
        pictured.add(crop.source)
        operators.push(...(await pictureOperators(page, crop, targetInk)))
        continue
      }
      const key = JSON.stringify([crop.source, crop.sourcePage, crop.rect])
      let form = forms.get(key)
      if (!form) {
        // An identity matrix keeps the form in the source's user space (the default would move
        // the region to the origin); the bounding box is the clip.
        form = await target.embedPage(from.page, cropEmbedBox(crop, from.ink), [1, 0, 0, 1, 0, 0])
        forms.set(key, form)
      }
      const name = page.node.newXObject('Crop', form.ref)
      operators.push(
        pushGraphicsState(),
        concatTransformationMatrix(...cropMatrix(crop, from.ink, targetInk)),
        drawObject(name),
        popGraphicsState(),
      )
    }
    page.pushOperators(...operators)
  }
}

/** Draws the ink of one page: highlighters first, blended with the paper, then the pen. */
function drawInkOnPdfPage(
  page: PDFPage,
  strokes: readonly StrokeObject[],
  matrix: Matrix,
  paper?: string,
): void {
  const context = page.doc.context
  const states = new Map<string, PDFName>()
  /** Opacity and blend mode, shared by the strokes of the page that use the same ones. */
  const state = (alpha: number, blend: string): PDFName => {
    const key = `${alpha}:${blend}`
    let name = states.get(key)
    if (!name) {
      name = page.node.newExtGState('Ink', context.obj({ Type: 'ExtGState', ca: alpha, BM: blend }))
      states.set(key, name)
    }
    return name
  }

  const blend = highlighterBlend(paper) === 'screen' ? 'Screen' : 'Multiply'
  const ordered = [
    ...strokes.filter((s) => s.tool === 'highlighter'),
    ...strokes.filter((s) => s.tool === 'pen'),
  ]
  const operators = [pushGraphicsState(), concatTransformationMatrix(...matrix)]
  for (const stroke of ordered) {
    const path = strokeOperators(strokeOutline(stroke))
    if (path.length === 0) continue
    const [r, g, b] = parseHex(stroke.color.slice(0, 7)) ?? [0, 0, 0]
    const alpha = stroke.color.length === 9 ? parseInt(stroke.color.slice(7), 16) / 255 : 1
    operators.push(pushGraphicsState())
    if (stroke.tool === 'highlighter') operators.push(setGraphicsState(state(alpha, blend)))
    else if (alpha < 1) operators.push(setGraphicsState(state(alpha, 'Normal')))
    operators.push(setFillingRgbColor(r / 255, g / 255, b / 255), ...path, popGraphicsState())
  }
  operators.push(popGraphicsState())
  page.pushOperators(...operators)
}

/**
 * Gives a copied page its own content list. Copies of the same source page share it, so drawing on
 * one would otherwise show on the others.
 */
function detachContents(page: PDFPage): void {
  const contents = page.node.Contents()
  if (contents instanceof PDFArray) {
    page.node.set(PDFName.of('Contents'), page.doc.context.obj(contents.asArray()))
  }
}

async function loadSource(bytes: Uint8Array, name: string): Promise<PDFDocument> {
  let document: PDFDocument
  try {
    // Loaded even if encrypted, to tell that case apart: pdf-lib cannot decrypt, so copying
    // would write unreadable pages.
    document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  } catch {
    throw new ExportError('source', name)
  }
  if (document.isEncrypted) throw new ExportError('protected', name)
  return document
}

/**
 * Empties the pages of `document` that are not in `wanted`. Links, form fields and article threads
 * refer to other pages and `copyPages` follows them, so a few pages of a book with a table of
 * contents would bring the whole book along. Those targets are not in the exported PDF anyway.
 */
function dropOtherPages(document: PDFDocument, wanted: readonly number[]): void {
  // `getPages` caches the list, so `copyPages` still finds the wanted pages afterwards.
  const pages = document.getPages()
  const kept = new Set(wanted.map((index) => pages[index]?.ref))
  for (const { ref } of pages) {
    if (!kept.has(ref)) document.context.assign(ref, PDFNull)
  }
}

/**
 * Copies the PDF pages among `pages` into `target`, one call per source so that fonts and images
 * shared between pages are stored once. Returns them by their index in `pages`.
 */
async function copySourcePages(
  target: PDFDocument,
  pages: readonly NotebookPage[],
  { board, sources, signal, rasterizer }: ExportInput,
): Promise<{ copied: Map<number, PDFPage>; pictured: Set<string> }> {
  const copied = new Map<number, PDFPage>()
  const pictured = new Set<string>()
  for (const source of board.sources) {
    const wanted = pages.flatMap((page, index) =>
      page.type === 'pdf' && page.source === source.id
        ? [{ index, sourceIndex: page.sourcePage - 1 }]
        : [],
    )
    if (wanted.length === 0) continue
    const bytes = sources[source.hash]
    if (!bytes) throw new ExportError('source', source.name)
    let document: PDFDocument
    try {
      document = await loadSource(bytes, source.name)
    } catch (error) {
      if (!rasterizer) throw error
      pictured.add(source.id)
      continue
    }
    signal?.throwIfAborted()
    let result: PDFPage[]
    try {
      const indices = wanted.map((w) => w.sourceIndex)
      detachLinks(document, indices)
      dropUnusedXObjects(document, indices)
      dropOtherPages(document, indices)
      result = await target.copyPages(document, indices)
      // A page exported twice is reached through its first copy.
      const targets = new Map<number, PDFRef>()
      result.forEach((page, i) => {
        if (!targets.has(indices[i]!)) targets.set(indices[i]!, page.ref)
      })
      attachLinks(result, targets)
    } catch {
      if (!rasterizer) throw new ExportError('source', source.name)
      pictured.add(source.id)
      continue
    }
    result.forEach((page, i) => copied.set(wanted[i]!.index, page))
    await yieldToUi()
    signal?.throwIfAborted()
  }
  return { copied, pictured }
}

/**
 * Draws the paper and pattern of blank pages. Equal pages share one form XObject, so the pattern
 * (hundreds of marks) is stored once however many pages use it.
 */
function templateDrawer(target: PDFDocument) {
  const forms = new Map<string, PDFEmbeddedPage>()
  return async (page: PDFPage, blank: BlankPage): Promise<void> => {
    const { size, template, background, spacing } = blank
    const key = JSON.stringify([size, template, background, spacing])
    let form = forms.get(key)
    if (!form) {
      const scratch = (await PDFDocument.create()).addPage([...size])
      drawTemplateOnPdfPage(scratch, size, template, background, spacing)
      form = await target.embedPage(scratch)
      forms.set(key, form)
    }
    page.drawPage(form)
  }
}

/**
 * The exported PDF. Rejects with an `ExportError`, or with the signal's reason when aborted.
 */
export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
  try {
    return await buildPdf(input)
  } finally {
    await input.rasterizer?.dispose?.()
  }
}

/**
 * Names of the sources among the chosen pages that cannot be copied, so their pages would be
 * exported as pictures. Lets the dialog warn before the export starts.
 */
export async function picturedSources(
  board: Board,
  sources: Record<string, Uint8Array>,
  pages: readonly NotebookPage[],
): Promise<string[]> {
  const names: string[] = []
  for (const source of board.sources) {
    const bytes = sources[source.hash]
    if (!bytes || !pages.some((p) => p.type === 'pdf' && p.source === source.id)) continue
    try {
      await loadSource(bytes, source.name)
    } catch {
      names.push(source.name)
    }
  }
  return names
}

async function buildPdf(input: ExportInput): Promise<Uint8Array> {
  const { board, options, onProgress, signal } = input
  signal?.throwIfAborted()
  const pages = options.pages
    ? options.pages.flatMap((number) => board.pages[number - 1] ?? [])
    : board.pages
  if (pages.length === 0) throw new ExportError('empty')

  const strokes = new Map<string, StrokeObject[]>()
  const marks = new Map<string, MarkObject[]>()
  const crops = new Map<string, CropObject[]>()
  const blocks = new Map<string, MarkdownObject[]>()
  const placedImages = new Map<string, ImageObject[]>()
  const add = <T>(map: Map<string, T[]>, page: string, item: T): void => {
    const list = map.get(page)
    if (list) list.push(item)
    else map.set(page, [item])
  }
  // What each page shows, lower layers first; hidden layers only when asked for.
  const onPage = new Map<string, NotebookObject[]>()
  for (const object of board.objects) add(onPage, object.page, object)
  const objects = [...new Set(pages)].flatMap((page) =>
    shownObjects(page, onPage.get(page.id) ?? [], options.hiddenLayers),
  )
  // A crop is part of what the page shows, not an annotation: it is exported either way.
  for (const object of objects) if (isCrop(object)) add(crops, object.page, object)
  // Pictures too: they are content, and they share the layer under the ink with crops.
  for (const object of objects) if (isImage(object)) add(placedImages, object.page, object)
  // So is a Markdown block: it is the page's content when the page is a Markdown page.
  if (input.markdown) {
    for (const object of objects) if (isMarkdown(object)) add(blocks, object.page, object)
  }
  if (options.annotations) {
    for (const object of objects) {
      if (isStroke(object)) add(strokes, object.page, object)
      else if (isMark(object)) add(marks, object.page, object)
    }
    // The wrapping of text boxes needs the same font metrics the screen uses.
    await loadTextMetrics()
  }

  const target = await PDFDocument.create()
  const fonts = fontPool(target)
  onProgress?.({ stage: 'pages', done: 0, total: pages.length })
  const { copied, pictured } = await copySourcePages(target, pages, input)
  const drawTemplate = templateDrawer(target)
  const drawCrops = cropDrawer(target, input, pictured)
  const drawImages = imageDrawer(target, input.assets ?? {}, input.rasterize)
  const pictures = new Map<string, PDFImage>()
  const drawBlocks = input.markdown ? markdownDrawer(target, input.markdown) : null

  for (const [index, page] of pages.entries()) {
    const output = copied.get(index)
    const ink = strokes.get(page.id)
    const extras = marks.get(page.id)
    const pasted = crops.get(page.id)
    const written = blocks.get(page.id)
    const placed = placedImages.get(page.id)
    if (page.type === 'blank') {
      const added = target.addPage([...page.size])
      await drawTemplate(added, page)
      const [width, height] = page.size
      const box = { x0: 0, y0: 0, x1: width, y1: height }
      if (pasted) await drawCrops(added, pasted, inkMatrix(box, 0))
      if (placed) await drawImages(added, placed, inkMatrix(box, 0))
      if (written && drawBlocks) await drawBlocks(added, written, inkMatrix(box, 0))
      if (ink) drawInkOnPdfPage(added, ink, inkMatrix(box, 0), page.background)
      if (extras) await drawMarksOnPdfPage(added, extras, inkMatrix(box, 0), fonts)
      added.setRotation(degrees(page.rotation))
    } else if (page.type === 'pdf' && pictured.has(page.source)) {
      // A source that cannot be copied: the page as pdf.js draws it, with the vector ink on top.
      const source = board.sources.find((s) => s.id === page.source)
      if (!source || !input.rasterizer) throw new ExportError('source', source?.name)
      const key = `${source.hash}:${page.sourcePage}`
      const raster = await input.rasterizer.page(source, page.sourcePage)
      signal?.throwIfAborted()
      let image = pictures.get(key)
      if (!image) {
        image = await target.embedJpg(raster.jpeg)
        pictures.set(key, image)
      }
      const added = target.addPage([raster.width, raster.height])
      added.drawImage(image, { x: 0, y: 0, width: raster.width, height: raster.height })
      const box = { x0: 0, y0: 0, x1: raster.width, y1: raster.height }
      const matrix = inkMatrix(box, 0)
      if (pasted) await drawCrops(added, pasted, matrix)
      if (written && drawBlocks) await drawBlocks(added, written, matrix)
      if (ink) drawInkOnPdfPage(added, ink, matrix)
      if (extras) await drawMarksOnPdfPage(added, extras, matrix, fonts)
      added.setRotation(degrees(page.rotation))
    } else {
      if (!output) throw new ExportError('source')
      target.addPage(output)
      const rotate = rightAngle(output.getRotation().angle)
      if (ink || extras || pasted || written || placed) {
        const box = visibleBox(output.getMediaBox(), output.getCropBox())
        const unit = Number(output.node.lookup(PDFName.of('UserUnit'))?.toString() ?? 1) || 1
        const matrix = inkMatrix(box, rotate, unit)
        detachContents(output)
        if (pasted) await drawCrops(output, pasted, matrix)
        if (placed) await drawImages(output, placed, matrix)
        if (written && drawBlocks) await drawBlocks(output, written, matrix)
        if (ink) drawInkOnPdfPage(output, ink, matrix)
        if (extras) await drawMarksOnPdfPage(output, extras, matrix, fonts)
      }
      output.setRotation(degrees((rotate + page.rotation) % 360))
    }
    onProgress?.({ stage: 'pages', done: index + 1, total: pages.length })
    await yieldToUi()
    signal?.throwIfAborted()
  }

  onProgress?.({ stage: 'saving', total: pages.length })
  await yieldToUi()
  const bytes = await target.save()
  signal?.throwIfAborted()
  return bytes
}
