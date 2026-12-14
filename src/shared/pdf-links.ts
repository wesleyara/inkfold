/**
 * Keeps internal links working across `copyPages`, which follows a link to its page and copies
 * that page as a loose object, outside the page tree. Destinations are swapped for a placeholder
 * in the source and then pointed at the exported page.
 */

import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFString,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'

/** Followed by the index of the destination page in the source. */
const PLACEHOLDER = '/InkfoldPage.'

const text = (object: unknown): string | undefined =>
  object instanceof PDFName || object instanceof PDFString || object instanceof PDFHexString
    ? object.decodeText()
    : undefined

const lookupIn = (dict: PDFDict, key: string): PDFObject | undefined =>
  dict.context.lookup(dict.get(PDFName.of(key)))

/** A destination array, whether it is given directly or as `<< /D [...] >>`. */
function destinationArray(object: PDFObject | undefined): PDFArray | undefined {
  if (object instanceof PDFDict) return destinationArray(lookupIn(object, 'D'))
  return object instanceof PDFArray ? object : undefined
}

/** The destinations a document names: the `/Dests` dictionary and the `/Dests` name tree. */
function namedDestinations(document: PDFDocument): Map<string, PDFArray> {
  const named = new Map<string, PDFArray>()
  const add = (name: unknown, value: PDFObject | undefined): void => {
    const key = text(name)
    const destination = destinationArray(value)
    if (key !== undefined && destination) named.set(key, destination)
  }

  const { context, catalog } = document
  const dictionary = lookupIn(catalog, 'Dests')
  if (dictionary instanceof PDFDict) {
    for (const [name, value] of dictionary.entries()) add(name, context.lookup(value))
  }

  const names = lookupIn(catalog, 'Names')
  const seen = new Set<PDFObject>()
  const nodes = [names instanceof PDFDict ? lookupIn(names, 'Dests') : undefined]
  while (nodes.length > 0) {
    const node = nodes.pop()
    if (!(node instanceof PDFDict) || seen.has(node)) continue
    seen.add(node)
    const kids = lookupIn(node, 'Kids')
    if (kids instanceof PDFArray) nodes.push(...kids.asArray().map((kid) => context.lookup(kid)))
    const pairs = lookupIn(node, 'Names')
    if (!(pairs instanceof PDFArray)) continue
    for (let i = 0; i + 1 < pairs.size(); i += 2) {
      add(context.lookup(pairs.get(i)), context.lookup(pairs.get(i + 1)))
    }
  }
  return named
}

function annotationsOf(page: PDFDict): PDFDict[] {
  const annotations = lookupIn(page, 'Annots')
  if (!(annotations instanceof PDFArray)) return []
  return annotations
    .asArray()
    .map((entry) => page.context.lookup(entry))
    .filter((entry) => entry instanceof PDFDict)
}

/** Where an annotation keeps its destination: `/Dest`, or `/D` of a `GoTo` action. */
function destinationOf(annotation: PDFDict) {
  const action = lookupIn(annotation, 'A')
  if (action instanceof PDFDict && lookupIn(action, 'S') === PDFName.of('GoTo')) {
    return { action, value: lookupIn(action, 'D') }
  }
  return { action: undefined, value: lookupIn(annotation, 'Dest') }
}

/**
 * Replaces, on the `wanted` pages of a source, the destinations that lead to another of them with
 * a placeholder, so that `copyPages` does not follow them. Named destinations become explicit
 * ones: the names are not carried over to the exported PDF. Changes `document`.
 */
export function detachLinks(document: PDFDocument, wanted: readonly number[]): void {
  const pages = document.getPages()
  const targets = new Map<PDFObject, number>(wanted.map((index) => [pages[index]!.ref, index]))
  let named: Map<string, PDFArray> | undefined

  for (const index of new Set(wanted)) {
    for (const annotation of annotationsOf(pages[index]!.node)) {
      const { action, value } = destinationOf(annotation)
      const name = text(value)
      const destination =
        name === undefined
          ? destinationArray(value)
          : (named ??= namedDestinations(document)).get(name)
      if (!destination || destination.size() === 0) continue
      const target = targets.get(destination.get(0))
      if (target === undefined) continue

      // A copy: named destinations and actions can be shared by several annotations.
      const detached = destination.clone(document.context)
      detached.set(0, PDFName.of(`${PLACEHOLDER.slice(1)}${target}`))
      if (action) {
        const copy = action.clone(document.context)
        copy.set(PDFName.of('D'), detached)
        annotation.set(PDFName.of('A'), copy)
      } else {
        annotation.set(PDFName.of('Dest'), detached)
      }
    }
  }
}

/** Points the placeholders of the exported pages at the page of `targets`, by source index. */
export function attachLinks(pages: readonly PDFPage[], targets: ReadonlyMap<number, PDFRef>): void {
  for (const page of pages) {
    for (const annotation of annotationsOf(page.node)) {
      const destination = destinationArray(destinationOf(annotation).value)
      const first = destination && destination.size() > 0 ? destination.get(0) : undefined
      if (!(first instanceof PDFName) || !first.asString().startsWith(PLACEHOLDER)) continue
      const target = targets.get(Number(first.asString().slice(PLACEHOLDER.length)))
      if (target) destination!.set(0, target)
    }
  }
}
