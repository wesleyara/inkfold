/**
 * LaTeX to vector outlines, for the PDF export. MathJax is loaded on first use (it is large and
 * only the export needs it) and writes one inline `<path>` per glyph, which `parseMathSvg` flattens.
 */

import { type MathVector, parseMathSvg } from '@shared/math-vector'
import { formulaStackSize } from '@shared/markdown-export'

interface Engine {
  convert: (tex: string, display: boolean) => string
}

let engine: Promise<Engine> | null = null

async function load(): Promise<Engine> {
  const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { AllPackages }] =
    await Promise.all([
      import('mathjax-full/js/mathjax.js'),
      import('mathjax-full/js/input/tex.js'),
      import('mathjax-full/js/output/svg.js'),
      import('mathjax-full/js/adaptors/liteAdaptor.js'),
      import('mathjax-full/js/handlers/html.js'),
      import('mathjax-full/js/input/tex/AllPackages.js'),
    ])
  const adaptor = liteAdaptor()
  RegisterHTMLHandler(adaptor)
  const document = mathjax.document('', {
    InputJax: new TeX({ packages: AllPackages.filter((name) => name !== 'bussproofs') }),
    OutputJax: new SVG({ fontCache: 'none' }),
  })
  return {
    convert: (tex, display) => adaptor.outerHTML(document.convert(tex, { display })),
  }
}

/** The formula `tex` as outlines. Throws if MathJax rejects it. */
export async function texToVector(tex: string, display = true): Promise<MathVector> {
  engine ??= load()
  const { convert } = await engine
  const svg = convert(tex, display)
  if (/data-mjx-error|merror/.test(svg)) throw new Error('Invalid LaTeX')
  return parseMathSvg(svg, (markup) => new DOMParser().parseFromString(markup, 'image/svg+xml'))
}

/**
 * The `$$ ... $$` and `$ ... $` formulas of a Markdown text, in order, with whether each is a
 * display formula.
 */
const FORMULA = /\$\$([\s\S]+?)\$\$|(?<![\\$])\$([^$\n]+?)\$(?!\$)/g

/** Whether `markdown` is nothing but formulas, so drawing the formulas draws all of it. */
export function isOnlyFormulas(markdown: string): boolean {
  const rest = markdown.replace(FORMULA, '')
  return rest.trim() === '' && extractFormulas(markdown).length > 0
}

export function extractFormulas(markdown: string): { tex: string; display: boolean }[] {
  const found: { tex: string; display: boolean }[] = []
  const withoutCode = markdown.replace(/```[\s\S]*?```|`[^`\n]*`/g, '')
  for (const m of withoutCode.matchAll(FORMULA)) {
    const tex = (m[1] ?? m[2] ?? '').trim()
    if (tex) found.push({ tex, display: m[1] !== undefined })
  }
  return found
}

/**
 * The size in points a formula block takes at `fontSize`: the formulas of `markdown` laid out the
 * way the export draws them. `null` when there is nothing to measure or LaTeX is invalid.
 */
export async function formulaBlockSize(
  markdown: string,
  fontSize: number,
): Promise<{ width: number; height: number } | null> {
  const found = extractFormulas(markdown)
  if (found.length === 0) return null
  try {
    const formulas = await Promise.all(found.map((f) => texToVector(f.tex, f.display)))
    return formulaStackSize(formulas, fontSize)
  } catch {
    return null
  }
}
