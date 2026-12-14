// @vitest-environment node
import { PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFRef } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { dropUnusedXObjects } from './pdf-resources'

type Entries = Record<string, PDFRef>

/** A document whose pages all share one `Resources` dictionary with `shared` as XObjects. */
async function setup() {
  const doc = await PDFDocument.create()
  const { context } = doc
  const image = () =>
    context.register(
      context.stream(new Uint8Array(4), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 2,
        Height: 2,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    )
  const form = (content: string, extra: Record<string, PDFDict> = {}) =>
    context.register(
      context.flateStream(content, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 10, 10],
        ...extra,
      }),
    )
  const xobjects = (entries: Entries) => context.obj(entries)
  const shared = context.obj({}) as PDFDict
  const resources = context.register(context.obj({ XObject: shared }))
  const page = (content: string) => {
    const added = doc.addPage([100, 100])
    added.node.set(PDFName.of('Resources'), resources)
    added.node.set(PDFName.of('Contents'), context.register(context.flateStream(content)))
    return added
  }
  const add = (entries: Entries) => {
    for (const [name, ref] of Object.entries(entries)) shared.set(PDFName.of(name), ref)
  }
  const namesIn = (dict: PDFDict) =>
    dict
      .keys()
      .map((key) => key.asString().slice(1))
      .sort()
  return { doc, context, image, form, page, add, shared, xobjects, namesIn }
}

describe('dropUnusedXObjects', () => {
  it('keeps only what the wanted pages draw from a shared dictionary', async () => {
    const { doc, image, page, add, shared, namesIn } = await setup()
    add({ A: image(), B: image(), C: image() })
    page('q /A Do Q')
    page('q /B Do Q')
    page('q /C Do Q')
    dropUnusedXObjects(doc, [0, 2])
    expect(namesIn(shared)).toEqual(['A', 'C'])
  })

  it('follows forms, with and without their own resources', async () => {
    const { doc, context, image, form, page, add, shared, xobjects, namesIn } = await setup()
    const nested = xobjects({ Deep: image(), Spare: image() })
    const inner = form('/Deep Do', { Resources: context.obj({ XObject: nested }) as PDFDict })
    nested.set(PDFName.of('Self'), inner)
    add({
      Outer: form('/Inherited Do'),
      Inherited: form('/Leaf Do'),
      Leaf: image(),
      Own: inner,
      Unused: form('/Lost Do'),
      Lost: image(),
    })
    page('/Outer Do /Own Do')
    dropUnusedXObjects(doc, [0])
    expect(namesIn(shared)).toEqual(['Inherited', 'Leaf', 'Outer', 'Own'])
    expect(namesIn(nested)).toEqual(['Deep'])
  })

  it('reads glyphs, patterns, soft masks and appearances', async () => {
    const { doc, context, image, form, page, add, shared, namesIn } = await setup()
    add({ Glyph: image(), Tile: image(), Mask: image(), Stamp: image(), Lost: image() })
    const first = page('BT /F1 12 Tf (a) Tj ET')
    const resources = first.node.Resources()!
    resources.set(
      PDFName.of('Font'),
      context.obj({
        F1: { Subtype: 'Type3', CharProcs: { a: form('/Glyph Do') } },
      }),
    )
    resources.set(PDFName.of('Pattern'), context.obj({ P1: form('/Tile Do') }))
    resources.set(
      PDFName.of('ExtGState'),
      context.obj({ G1: { SMask: { S: 'Alpha', G: form('/Mask Do') } } }),
    )
    first.node.set(
      PDFName.of('Annots'),
      context.obj([{ Subtype: 'Stamp', AP: { N: { On: form('/Stamp Do') } } }]),
    )
    dropUnusedXObjects(doc, [0])
    expect(namesIn(shared)).toEqual(['Glyph', 'Mask', 'Stamp', 'Tile'])
  })

  it('matches names written with escapes', async () => {
    const { doc, image, page, add, shared } = await setup()
    add({ 'Im 1': image(), Imé: image(), Lost: image() })
    page('/Im#201 Do /Im#e9 Do')
    dropUnusedXObjects(doc, [0])
    expect(shared.keys()).toHaveLength(2)
  })

  it.each([
    ['an unsupported filter', { Filter: 'JBIG2Decode' }],
    ['a predictor', { Filter: 'FlateDecode', DecodeParms: { Predictor: 12 } }],
  ])('keeps everything when a stream has %s', async (_, dict) => {
    const { doc, context, image, page, add, shared, namesIn } = await setup()
    add({ A: image(), B: image() })
    const first = page('/A Do')
    const unreadable = PDFRawStream.of(context.obj(dict) as PDFDict, new Uint8Array([1, 2, 3]))
    first.node.set(
      PDFName.of('Contents'),
      context.obj([first.node.get(PDFName.of('Contents'))!, context.register(unreadable)]),
    )
    dropUnusedXObjects(doc, [0])
    expect(namesIn(shared)).toEqual(['A', 'B'])
  })
})
