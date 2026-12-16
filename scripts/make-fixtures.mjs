// Generates the sample PDFs in tests/fixtures/ with pdf-lib.
// They contain only generated text and shapes, no third-party content.
// tests/fixtures/locked.pdf (password "secret") is not made here: pdf-lib cannot encrypt. It was
// made from sample-b.pdf with Ghostscript:
//   gs -q -dNOPAUSE -dBATCH -sDEVICE=pdfwrite -sOwnerPassword=owner -sUserPassword=secret \
//      -dEncryptionR=3 -dKeyLength=128 -sOutputFile=tests/fixtures/locked.pdf tests/fixtures/sample-b.pdf
// tests/fixtures/owner-locked.pdf has only an owner password (opens without one, no changes
// allowed), the case that makes the export fall back to images:
//   gs -q -dNOPAUSE -dBATCH -sDEVICE=pdfwrite -sOwnerPassword=owner -dEncryptionR=3 -dKeyLength=128 \
//      -dPermissions=-3904 -sOutputFile=tests/fixtures/owner-locked.pdf tests/fixtures/sample-b.pdf
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib'

const outDir = resolve(import.meta.dirname, '../tests/fixtures')

const FIXTURES = [
  { file: 'sample-a.pdf', title: 'Sample A', pages: 3, size: [595.28, 841.89] }, // A4
  { file: 'sample-b.pdf', title: 'Sample B', pages: 2, size: [612, 792] }, // Letter
  { file: 'sample-c.pdf', title: 'Sample C', pages: 5, size: [595.28, 841.89] },
  // A long document for the viewer's scrolling and virtualization test.
  { file: 'long.pdf', title: 'Long', pages: 200, size: [595.28, 841.89] },
]

async function build({ title, pages, size }) {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'))
  doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage(size)
    const { width, height } = page.getSize()
    page.drawText(`${title} - page ${i} of ${pages}`, {
      x: 56,
      y: height - 96,
      size: 22,
      font,
      color: rgb(0.1, 0.1, 0.12),
    })
    page.drawRectangle({
      x: 56,
      y: height - 400,
      width: width - 112,
      height: 240,
      borderColor: rgb(0.17, 0.33, 0.79),
      borderWidth: 1.5,
    })
  }
  return doc.save()
}

/** A sideways scan: `/Rotate 90` and a crop box that does not start at the origin. */
async function buildRotated() {
  const doc = await PDFDocument.create()
  doc.setTitle('Rotated')
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'))
  doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([700, 900])
  page.setCropBox(50, 30, 595, 842)
  page.setRotation(degrees(90))
  page.drawText('Rotated page', { x: 120, y: 120, size: 22, font, rotate: degrees(90) })
  return doc.save()
}

/**
 * Six pages with an outline (pdf-lib has no API for one, so it is built object by object): nested
 * and closed entries, a named destination and a web link.
 */
async function buildOutline() {
  const doc = await PDFDocument.create()
  doc.setTitle('Outline')
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'))
  doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = []
  for (let i = 1; i <= 6; i++) {
    const page = doc.addPage([595.28, 841.89])
    page.drawText(`Outline - page ${i} of 6`, { x: 56, y: 745, size: 22, font })
    pages.push(page)
  }
  const { context, catalog } = doc
  const fit = (index) => context.obj([pages[index].ref, 'Fit'])
  catalog.set(PDFName.of('Dests'), context.obj({ appendix: context.obj([pages[5].ref, 'Fit']) }))

  /** Writes a level of entries under `parent` and links them to it. */
  const level = (entries, parent) => {
    const refs = entries.map(() => context.nextRef())
    entries.forEach((entry, i) => {
      const dict = context.obj({ Parent: parent })
      dict.set(PDFName.of('Title'), PDFHexString.fromText(entry.title))
      if (entry.page !== undefined) dict.set(PDFName.of('Dest'), fit(entry.page))
      if (entry.named) dict.set(PDFName.of('Dest'), PDFName.of(entry.named))
      if (entry.url) {
        dict.set(PDFName.of('A'), context.obj({ S: 'URI', URI: PDFString.of(entry.url) }))
      }
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1])
      if (i < refs.length - 1) dict.set(PDFName.of('Next'), refs[i + 1])
      if (entry.children) {
        const children = level(entry.children, refs[i])
        dict.set(PDFName.of('First'), children[0])
        dict.set(PDFName.of('Last'), children.at(-1))
        dict.set(
          PDFName.of('Count'),
          PDFNumber.of(entry.closed ? -children.length : children.length),
        )
      }
      context.assign(refs[i], dict)
    })
    return refs
  }

  const root = context.nextRef()
  const top = level(
    [
      { title: 'Chapter 1', page: 0, children: [{ title: 'Section 1.1', page: 1 }] },
      { title: 'Chapter 2', page: 2, closed: true, children: [{ title: 'Section 2.1', page: 3 }] },
      { title: 'Chapter 3', page: 4 },
      { title: 'Appendix', named: 'appendix' },
      { title: 'Website', url: 'https://example.com' },
    ],
    root,
  )
  context.assign(
    root,
    context.obj({ Type: 'Outlines', First: top[0], Last: top.at(-1), Count: top.length }),
  )
  catalog.set(PDFName.of('Outlines'), root)
  return doc.save()
}

/**
 * Five pages with link annotations on page 1, top to bottom: pages 3 (explicit), 5 (named) and 4,
 * a web page, an email address and a scheme the app must not open.
 */
async function buildLinks() {
  const doc = await PDFDocument.create()
  doc.setTitle('Links')
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'))
  doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = []
  for (let i = 1; i <= 5; i++) {
    const page = doc.addPage([595.28, 841.89])
    page.drawText(`Links - page ${i} of 5`, { x: 56, y: 745, size: 22, font })
    pages.push(page)
  }
  const { context, catalog } = doc
  const fit = (index) => context.obj([pages[index].ref, 'Fit'])
  catalog.set(PDFName.of('Dests'), context.obj({ appendix: fit(4) }))

  const uri = (url) => ({ A: context.obj({ S: 'URI', URI: PDFString.of(url) }) })
  const links = [
    ['Go to page 3', { Dest: fit(2) }],
    ['Go to the appendix', { Dest: PDFName.of('appendix') }],
    ['Go to page 4', { A: context.obj({ S: 'GoTo', D: fit(3) }) }],
    ['Website', uri('https://example.com/docs')],
    ['Email', uri('mailto:someone@example.com')],
    ['Local file', uri('file:///etc/hostname')],
  ]
  const annotations = links.map(([label, target], i) => {
    const y = 660 - i * 60
    pages[0].drawText(label, { x: 60, y: y + 12, size: 16, font, color: rgb(0.17, 0.33, 0.79) })
    return context.register(
      context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [56, y, 296, y + 40],
        Border: [0, 0, 0],
        ...target,
      }),
    )
  })
  pages[0].node.set(PDFName.of('Annots'), context.obj(annotations))
  return doc.save()
}

await mkdir(outDir, { recursive: true })
await writeFile(resolve(outDir, 'links.pdf'), await buildLinks())
console.log('wrote tests/fixtures/links.pdf (5 pages)')
await writeFile(resolve(outDir, 'outline.pdf'), await buildOutline())
console.log('wrote tests/fixtures/outline.pdf (6 pages)')
await writeFile(resolve(outDir, 'rotated.pdf'), await buildRotated())
console.log('wrote tests/fixtures/rotated.pdf (1 page)')
for (const spec of FIXTURES) {
  await writeFile(resolve(outDir, spec.file), await build(spec))
  console.log(`wrote tests/fixtures/${spec.file} (${spec.pages} pages)`)
}
