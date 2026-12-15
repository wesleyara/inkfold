/**
 * Turns the SVG that MathJax writes for a formula (`fontCache: 'none'`, so every glyph is an inline
 * `<path>`) into flat outlines in one coordinate space. The PDF export draws those as vector paths,
 * so a formula stays sharp at any zoom. Pure: it only needs a `DOMParser`.
 *
 * KaTeX, which the editor shows on screen, cannot do this: it writes HTML and web fonts, never
 * outlines. MathJax draws the same TeX, so the exported formula matches what was typed.
 */

/** `[a, b, c, d, e, f]`: `x' = a x + c y + e`, `y' = b x + d y + f` (SVG order). */
type Matrix = [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export interface MathVector {
  /** Size of the formula in MathJax units (1000 per em). */
  width: number
  height: number
  /** Where the baseline sits, in the same units, measured from the top (y grows downward). */
  baseline: number
  /** Closed outlines to fill, as SVG path data in a space whose origin is the top left corner. */
  paths: string[]
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

const numbers = (text: string): number[] =>
  (text.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)

/** The matrix of an SVG `transform` attribute (translate, scale, matrix). */
export function parseTransform(value: string | null): Matrix {
  let result = IDENTITY
  if (!value) return result
  for (const match of value.matchAll(/(translate|scale|matrix)\(([^)]*)\)/g)) {
    const args = numbers(match[2]!)
    let m: Matrix
    if (match[1] === 'translate') m = [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0]
    else if (match[1] === 'scale') m = [args[0] ?? 1, 0, 0, args[1] ?? args[0] ?? 1, 0, 0]
    else if (args.length === 6) m = args as Matrix
    else throw new Error(`Unsupported transform: ${match[0]}`)
    result = multiply(result, m)
  }
  return result
}

const fix = (value: number): string => String(Math.round(value * 100) / 100)

/** Path data `d` with every point carried through `m`. Absolute commands only (what MathJax writes). */
export function transformPath(d: string, m: Matrix): string {
  const point = (x: number, y: number): string =>
    `${fix(m[0] * x + m[2] * y + m[4])} ${fix(m[1] * x + m[3] * y + m[5])}`
  const out: string[] = []
  let cx = 0
  let cy = 0
  // Last control point and the command it came from, which `S` and `T` reflect.
  let lx = 0
  let ly = 0
  let last = ''
  for (const match of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const command = match[1]!
    const args = numbers(match[2]!)
    switch (command) {
      case 'M':
      case 'L':
        for (let i = 0; i + 1 < args.length; i += 2) {
          cx = args[i]!
          cy = args[i + 1]!
          out.push(`${i === 0 ? command : 'L'}${point(cx, cy)}`)
        }
        break
      case 'H':
        for (const x of args) {
          cx = x
          out.push(`L${point(cx, cy)}`)
        }
        break
      case 'V':
        for (const y of args) {
          cy = y
          out.push(`L${point(cx, cy)}`)
        }
        break
      case 'Q':
        for (let i = 0; i + 3 < args.length; i += 4) {
          out.push(`Q${point(args[i]!, args[i + 1]!)} ${point(args[i + 2]!, args[i + 3]!)}`)
          cx = args[i + 2]!
          cy = args[i + 3]!
        }
        break
      case 'C':
        for (let i = 0; i + 5 < args.length; i += 6) {
          out.push(
            `C${point(args[i]!, args[i + 1]!)} ${point(args[i + 2]!, args[i + 3]!)} ${point(args[i + 4]!, args[i + 5]!)}`,
          )
          cx = args[i + 4]!
          cy = args[i + 5]!
        }
        break
      case 'Z':
      case 'z':
        out.push('Z')
        break
      case 'S':
        for (let i = 0; i + 3 < args.length; i += 4) {
          const smooth = last === 'C' || last === 'S'
          const x1 = smooth ? 2 * cx - lx : cx
          const y1 = smooth ? 2 * cy - ly : cy
          out.push(
            `C${point(x1, y1)} ${point(args[i]!, args[i + 1]!)} ${point(args[i + 2]!, args[i + 3]!)}`,
          )
          lx = args[i]!
          ly = args[i + 1]!
          cx = args[i + 2]!
          cy = args[i + 3]!
          last = 'S'
        }
        break
      case 'T':
        for (let i = 0; i + 1 < args.length; i += 2) {
          const smooth = last === 'Q' || last === 'T'
          const x1 = smooth ? 2 * cx - lx : cx
          const y1 = smooth ? 2 * cy - ly : cy
          out.push(`Q${point(x1, y1)} ${point(args[i]!, args[i + 1]!)}`)
          lx = x1
          ly = y1
          cx = args[i]!
          cy = args[i + 1]!
          last = 'T'
        }
        break
      default:
        throw new Error(`Unsupported path command: ${command}`)
    }
    if (command !== 'S' && command !== 'T') {
      last = command
      if (command === 'Q') {
        lx = Number(args[args.length - 4])
        ly = Number(args[args.length - 3])
      } else if (command === 'C') {
        lx = Number(args[args.length - 4])
        ly = Number(args[args.length - 3])
      }
    }
  }
  return out.join('')
}

function walk(element: Element, parent: Matrix, paths: string[]): void {
  for (const child of Array.from(element.children)) {
    const tag = child.tagName.toLowerCase()
    if (tag === 'defs' || tag === 'title' || tag === 'desc') continue
    let m = multiply(parent, parseTransform(child.getAttribute('transform')))
    if (tag === 'path') {
      const d = child.getAttribute('d')
      if (d) paths.push(transformPath(d, m))
    } else if (tag === 'rect') {
      const x = Number(child.getAttribute('x') ?? 0)
      const y = Number(child.getAttribute('y') ?? 0)
      const w = Number(child.getAttribute('width'))
      const h = Number(child.getAttribute('height'))
      if (w > 0 && h > 0) {
        paths.push(transformPath(`M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`, m))
      }
    } else if (tag === 'svg') {
      m = multiply(m, nestedViewport(child))
      walk(child, m, paths)
    } else if (tag === 'g' || tag === 'a') {
      walk(child, m, paths)
    } else if (tag === 'text') {
      // Characters outside MathJax's TeX fonts come out as live text, which has no outline here:
      // better an error (the export falls back to a picture) than letters missing from the PDF.
      throw new Error('Formula SVG has text outside the TeX fonts')
    } else if (tag === 'use') {
      throw new Error('Formula SVG uses <use>: render it with fontCache "none"')
    }
  }
}

/** The matrix that maps a nested `<svg>`'s `viewBox` onto its `x`, `y`, `width`, `height`. */
function nestedViewport(svg: Element): Matrix {
  const x = Number(svg.getAttribute('x') ?? 0)
  const y = Number(svg.getAttribute('y') ?? 0)
  const box = numbers(svg.getAttribute('viewBox') ?? '')
  const width = Number(svg.getAttribute('width'))
  const height = Number(svg.getAttribute('height'))
  if (box.length !== 4 || !(width > 0) || !(height > 0)) return [1, 0, 0, 1, x, y]
  const sx = width / box[2]!
  const sy = height / box[3]!
  const align = svg.getAttribute('preserveAspectRatio') ?? 'xMidYMid'
  const uniform = align.startsWith('none') ? null : Math.min(sx, sy)
  const kx = uniform ?? sx
  const ky = uniform ?? sy
  const slackX = width - box[2]! * kx
  const slackY = height - box[3]! * ky
  const ox = align.includes('xMid') ? slackX / 2 : align.includes('xMax') ? slackX : 0
  const oy = align.includes('YMid') ? slackY / 2 : align.includes('YMax') ? slackY : 0
  return [kx, 0, 0, ky, x + ox - box[0]! * kx, y + oy - box[1]! * ky]
}

/**
 * Flattens MathJax SVG markup to outlines. `svg` is the string `adaptor.outerHTML` gives for a
 * formula; it may be wrapped in `<mjx-container>`.
 */
export function parseMathSvg(svg: string, parse: (markup: string) => Document): MathVector {
  const doc = parse(svg.replace(/^\s*<mjx-container[^>]*>|<\/mjx-container>\s*$/g, ''))
  const root = doc.documentElement
  const box = numbers(root.getAttribute('viewBox') ?? '')
  if (root.tagName.toLowerCase() !== 'svg' || box.length !== 4) {
    throw new Error('Not a MathJax SVG')
  }
  const [minX, minY, width, height] = box as [number, number, number, number]
  const paths: string[] = []
  // The root's own origin is the viewBox's top left corner.
  walk(root, [1, 0, 0, 1, -minX, -minY], paths)
  return { width, height, baseline: -minY, paths }
}
