/**
 * Builds the exported PDF of a notebook: the pages in notebook order, copied from their sources
 * (or generated for blank pages), with the ink drawn on top as vector paths.
 */

import {
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  degrees,
  fill,
  moveTo,
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNull,
  popGraphicsState,
  pushGraphicsState,
  setFillingRgbColor,
  setGraphicsState,
  type PDFEmbeddedPage,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'
import { highlighterBlend, outlinePath, strokeOutline, type Point } from './ink'
import {
  isStroke,
  type BlankPage,
  type Board,
  type NotebookPage,
  type StrokeObject,
} from './notebook'
import { parseHex } from './page-template'
import { attachLinks, detachLinks } from './pdf-links'
import { dropUnusedXObjects } from './pdf-resources'
import { drawTemplateOnPdfPage } from './page-template-pdf'

export interface ExportOptions {
  /** 1-based positions in the notebook, or `null` for every page. */
  pages: number[] | null
  /** False leaves the ink out: only the assembled pages. */
  annotations: boolean
}

export type ExportProgress =
  { stage: 'pages'; done: number; total: number } | { stage: 'saving'; total: number }

export interface ExportInput {
  board: Board
  /** Source PDF bytes keyed by SHA-256 hash. */
  sources: Record<string, Uint8Array>
  options: ExportOptions
  onProgress?: (progress: ExportProgress) => void
  signal?: AbortSignal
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
  { board, sources, signal }: ExportInput,
): Promise<Map<number, PDFPage>> {
  const copied = new Map<number, PDFPage>()
  for (const source of board.sources) {
    const wanted = pages.flatMap((page, index) =>
      page.type === 'pdf' && page.source === source.id
        ? [{ index, sourceIndex: page.sourcePage - 1 }]
        : [],
    )
    if (wanted.length === 0) continue
    const bytes = sources[source.hash]
    if (!bytes) throw new ExportError('source', source.name)
    const document = await loadSource(bytes, source.name)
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
      throw new ExportError('source', source.name)
    }
    result.forEach((page, i) => copied.set(wanted[i]!.index, page))
    await yieldToUi()
    signal?.throwIfAborted()
  }
  return copied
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
  const { board, options, onProgress, signal } = input
  signal?.throwIfAborted()
  const pages = options.pages
    ? options.pages.flatMap((number) => board.pages[number - 1] ?? [])
    : board.pages
  if (pages.length === 0) throw new ExportError('empty')

  const strokes = new Map<string, StrokeObject[]>()
  if (options.annotations) {
    for (const object of board.objects) {
      if (!isStroke(object)) continue
      const list = strokes.get(object.page)
      if (list) list.push(object)
      else strokes.set(object.page, [object])
    }
  }

  const target = await PDFDocument.create()
  onProgress?.({ stage: 'pages', done: 0, total: pages.length })
  const copied = await copySourcePages(target, pages, input)
  const drawTemplate = templateDrawer(target)

  for (const [index, page] of pages.entries()) {
    const output = copied.get(index)
    const ink = strokes.get(page.id)
    if (page.type === 'blank') {
      const added = target.addPage([...page.size])
      await drawTemplate(added, page)
      const [width, height] = page.size
      const box = { x0: 0, y0: 0, x1: width, y1: height }
      if (ink) drawInkOnPdfPage(added, ink, inkMatrix(box, 0), page.background)
      added.setRotation(degrees(page.rotation))
    } else {
      if (!output) throw new ExportError('source')
      target.addPage(output)
      const rotate = rightAngle(output.getRotation().angle)
      if (ink) {
        const box = visibleBox(output.getMediaBox(), output.getCropBox())
        const unit = Number(output.node.lookup(PDFName.of('UserUnit'))?.toString() ?? 1) || 1
        detachContents(output)
        drawInkOnPdfPage(output, ink, inkMatrix(box, rotate, unit))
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
