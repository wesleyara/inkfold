/**
 * Leaves out of a source the images that no exported page draws. Generators often give every page
 * the same `Resources` dictionary, and `copyPages` copies all of it.
 *
 * An image lost here is a hole in the exported page, so this errs on the side of keeping:
 * - any `/Name` found in any content stream of the wanted pages counts as used, wherever it is;
 * - names are pooled across pages, forms, patterns, glyphs and appearances, so what inherits the
 *   resources of another needs no special case;
 * - a stream that cannot be read leaves the whole source untouched.
 */

import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

const lookupIn = (dict: PDFDict, key: string): PDFObject | undefined =>
  dict.context.lookup(dict.get(PDFName.of(key)))

const valuesOf = (object: PDFObject | undefined): PDFObject[] =>
  object instanceof PDFDict
    ? object.values().flatMap((value) => object.context.lookup(value) ?? [])
    : []

/** White space and delimiters: what ends a name. */
const NAME_END = new Set([
  0,
  9,
  10,
  12,
  13,
  32,
  ...Array.from('()<>[]{}/%', (c) => c.charCodeAt(0)),
])

const unescapeName = (name: string): string =>
  name.replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))

function addNames(bytes: Uint8Array, names: Set<string>): void {
  for (let i = bytes.indexOf(0x2f); i !== -1; i = bytes.indexOf(0x2f, i + 1)) {
    let name = ''
    for (let j = i + 1; j < bytes.length && !NAME_END.has(bytes[j]!); j += 1) {
      name += String.fromCharCode(bytes[j]!)
    }
    names.add(unescapeName(name))
  }
}

/** The bytes of a content stream. Throws if they cannot be told for sure. */
function decode(stream: PDFStream): Uint8Array {
  if (!(stream instanceof PDFRawStream)) throw new Error('Unreadable stream')
  // `decodePDFRawStream` ignores predictors, and would return something else without complaint.
  const parms = lookupIn(stream.dict, 'DecodeParms')
  const all =
    parms instanceof PDFArray ? parms.asArray().map((p) => stream.dict.context.lookup(p)) : [parms]
  if (all.some((p) => p instanceof PDFDict && p.has(PDFName.of('Predictor')))) {
    throw new Error('Unsupported predictor')
  }
  return decodePDFRawStream(stream).decode()
}

/**
 * The `XObject` dictionaries reachable from the wanted pages, and the names their content uses.
 * A form is only read once its name shows up.
 */
function findUsage(document: PDFDocument, wanted: readonly number[]) {
  const names = new Set<string>()
  const xobjects = new Set<PDFDict>()
  const seen = new Set<PDFObject>()
  const unread: PDFStream[] = []

  const once = (object: PDFObject): boolean => !seen.has(object) && !!seen.add(object)

  const read = (stream: PDFObject | undefined): void => {
    if (stream instanceof PDFStream && once(stream)) unread.push(stream)
  }

  /** A form XObject, tiling pattern, soft mask group or appearance. */
  const form = (stream: PDFObject | undefined): void => {
    if (!(stream instanceof PDFStream)) return
    read(stream)
    resources(lookupIn(stream.dict, 'Resources'))
  }

  const font = (dict: PDFObject | undefined): void => {
    if (!(dict instanceof PDFDict) || !once(dict)) return
    // Only Type3 fonts have glyphs drawn by content streams.
    valuesOf(lookupIn(dict, 'CharProcs')).forEach(read)
    resources(lookupIn(dict, 'Resources'))
  }

  const graphicsState = (dict: PDFObject | undefined): void => {
    if (!(dict instanceof PDFDict)) return
    const mask = lookupIn(dict, 'SMask')
    if (mask instanceof PDFDict) form(lookupIn(mask, 'G'))
    const set = lookupIn(dict, 'Font')
    if (set instanceof PDFArray && set.size() > 0) font(dict.context.lookup(set.get(0)))
  }

  function resources(dict: PDFObject | undefined): void {
    if (!(dict instanceof PDFDict) || !once(dict)) return
    const own = lookupIn(dict, 'XObject')
    if (own instanceof PDFDict) xobjects.add(own)
    valuesOf(lookupIn(dict, 'Font')).forEach(font)
    valuesOf(lookupIn(dict, 'ExtGState')).forEach(graphicsState)
    for (const pattern of valuesOf(lookupIn(dict, 'Pattern'))) {
      if (pattern instanceof PDFStream) form(pattern)
      else if (pattern instanceof PDFDict) graphicsState(lookupIn(pattern, 'ExtGState'))
    }
  }

  const pages = document.getPages()
  for (const index of new Set(wanted)) {
    const { node } = pages[index]!
    resources(node.Resources())
    const contents = node.Contents()
    if (contents instanceof PDFArray) {
      contents.asArray().forEach((part) => read(node.context.lookup(part)))
    } else read(contents)

    const annotations = lookupIn(node, 'Annots')
    if (!(annotations instanceof PDFArray)) continue
    for (const entry of annotations.asArray()) {
      const annotation = node.context.lookup(entry)
      if (!(annotation instanceof PDFDict)) continue
      // `/N`, `/R` and `/D`, each one appearance or one per state.
      for (const appearance of valuesOf(lookupIn(annotation, 'AP'))) {
        if (appearance instanceof PDFStream) form(appearance)
        else valuesOf(appearance).forEach(form)
      }
    }
  }

  while (unread.length > 0) {
    for (let stream = unread.pop(); stream; stream = unread.pop()) addNames(decode(stream), names)
    for (const dict of xobjects) {
      for (const [key, value] of dict.entries()) {
        if (!names.has(unescapeName(key.asString().slice(1)))) continue
        const object = dict.context.lookup(value)
        if (!(object instanceof PDFStream)) continue
        if (lookupIn(object.dict, 'Subtype') !== PDFName.of('Image')) form(object)
      }
    }
  }
  return { names, xobjects }
}

/**
 * Removes from the resources of the `wanted` pages the XObjects that none of them uses. Changes
 * `document`, whose other pages must not be exported.
 */
export function dropUnusedXObjects(document: PDFDocument, wanted: readonly number[]): void {
  let usage: ReturnType<typeof findUsage>
  try {
    usage = findUsage(document, wanted)
  } catch {
    return
  }
  for (const dict of usage.xobjects) {
    for (const key of dict.keys()) {
      if (!usage.names.has(unescapeName(key.asString().slice(1)))) dict.delete(key)
    }
  }
}
