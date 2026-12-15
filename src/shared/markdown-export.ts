/**
 * Draws Markdown blocks into the exported PDF. Formulas (`kind: 'formula'`) are drawn as vector
 * outlines, so they stay sharp at any zoom; code, diagrams and the rest of a block's preview come
 * as a picture the renderer makes. Both arrive through `MarkdownRenderer`, so this stays pure.
 */

import {
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  drawObject,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setFillingRgbColor,
  type PDFDocument,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib'

import type { MathVector } from './math-vector'
import type { MarkdownObject } from './notebook'

/** What the renderer provides: the DOM and MathJax live there. */
export interface MarkdownRenderer {
  /** The formulas of a block as outlines, in order; empty when it has none. */
  formulas(block: MarkdownObject): Promise<MathVector[]>
  /** The block's rendered preview as PNG bytes, or `null` when it cannot be drawn. */
  image(block: MarkdownObject): Promise<Uint8Array | null>
}

type Matrix = [number, number, number, number, number, number]

/** MathJax writes 1000 units per em. */
const UNITS_PER_EM = 1000
/** Space between stacked formulas, in em. */
const FORMULA_GAP_EM = 0.4

/** PDF operators for path data made of absolute M, L, Q, C and Z (what `math-vector` writes). */
export function pathOperators(d: string): PDFOperator[] {
  const operators: PDFOperator[] = []
  let cx = 0
  let cy = 0
  for (const match of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const args = (match[2]!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
    switch (match[1]) {
      case 'M':
        operators.push(moveTo(args[0]!, args[1]!))
        cx = args[0]!
        cy = args[1]!
        break
      case 'L':
        operators.push(lineTo(args[0]!, args[1]!))
        cx = args[0]!
        cy = args[1]!
        break
      case 'Q': {
        const [x1, y1, x, y] = args as [number, number, number, number]
        // A quadratic curve is the cubic whose controls sit two thirds of the way to its own.
        operators.push(
          appendBezierCurve(
            cx + ((x1 - cx) * 2) / 3,
            cy + ((y1 - cy) * 2) / 3,
            x + ((x1 - x) * 2) / 3,
            y + ((y1 - y) * 2) / 3,
            x,
            y,
          ),
        )
        cx = x
        cy = y
        break
      }
      case 'C':
        operators.push(
          appendBezierCurve(args[0]!, args[1]!, args[2]!, args[3]!, args[4]!, args[5]!),
        )
        cx = args[4]!
        cy = args[5]!
        break
      default:
        operators.push(closePath())
    }
  }
  return operators
}

/** Size in points of `formulas` stacked at `fontSize`: what a formula block is sized to. */
export function formulaStackSize(
  formulas: readonly MathVector[],
  fontSize: number,
): { width: number; height: number } {
  const scale = fontSize / UNITS_PER_EM
  const gaps = Math.max(formulas.length - 1, 0) * FORMULA_GAP_EM * fontSize
  return {
    width: Math.max(0, ...formulas.map((f) => f.width)) * scale,
    height: formulas.reduce((sum, f) => sum + f.height * scale, 0) + gaps,
  }
}

/** The operators that fill `formulas` stacked from the block's top left corner. */
export function formulaOperators(
  block: MarkdownObject,
  formulas: readonly MathVector[],
): PDFOperator[] {
  const scale = block.fontSize / UNITS_PER_EM
  const operators: PDFOperator[] = []
  let y = block.y
  for (const math of formulas) {
    operators.push(
      pushGraphicsState(),
      concatTransformationMatrix(scale, 0, 0, scale, block.x, y),
      setFillingRgbColor(0, 0, 0),
    )
    for (const path of math.paths) operators.push(...pathOperators(path), fill())
    operators.push(popGraphicsState())
    y += math.height * scale + FORMULA_GAP_EM * block.fontSize
  }
  return operators
}

/** Draws the blocks of one page; `matrix` takes ink coordinates to the PDF page. */
export function markdownDrawer(target: PDFDocument, renderer: MarkdownRenderer) {
  const images = new Map<string, PDFImage>()
  return async (
    page: PDFPage,
    blocks: readonly MarkdownObject[],
    matrix: Matrix,
  ): Promise<void> => {
    const operators: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(...matrix)]
    for (const block of blocks) {
      if (block.markdown.trim() === '') continue
      if (block.kind === 'formula') {
        const formulas = await renderer.formulas(block)
        if (formulas.length > 0) {
          operators.push(...formulaOperators(block, formulas))
          continue
        }
      }
      const bytes = await renderer.image(block)
      if (!bytes) continue
      let image = images.get(block.id)
      if (!image) {
        image = await target.embedPng(bytes)
        images.set(block.id, image)
      }
      const name = page.node.newXObject('Md', image.ref)
      operators.push(
        pushGraphicsState(),
        // The unit square of an image points up, ink coordinates point down: flip it.
        concatTransformationMatrix(
          block.width,
          0,
          0,
          -block.height,
          block.x,
          block.y + block.height,
        ),
        drawObject(name),
        popGraphicsState(),
      )
    }
    operators.push(popGraphicsState())
    page.pushOperators(...operators)
  }
}
