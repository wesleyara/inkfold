import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'

const dir = resolve(import.meta.dirname, '../fixtures')

describe('PDF fixtures', () => {
  it.each([
    ['sample-a.pdf', 3],
    ['sample-b.pdf', 2],
    ['sample-c.pdf', 5],
    ['long.pdf', 200],
  ])('%s has %i pages', async (file, pages) => {
    const doc = await PDFDocument.load(readFileSync(resolve(dir, file)))
    expect(doc.getPageCount()).toBe(pages)
  })
})
