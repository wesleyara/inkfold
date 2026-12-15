// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { objectAt, objectsBounds, objectsInPolygon, transformObjects } from './lasso'
import {
  boxFromCorners,
  hitsMarkdown,
  mapMarkdownCenter,
  newMarkdown,
  pageBlockBox,
  transformMarkdown,
} from './markdown-block'
import { createEmptyBoard, parseBoard, type MarkdownObject } from './notebook'

const block = (extra: Partial<MarkdownObject> = {}): MarkdownObject => ({
  ...newMarkdown('m', 'p', 'block', { x: 100, y: 100, width: 200, height: 100 }, '# Hi'),
  ...extra,
})

describe('transformMarkdown', () => {
  const from = { x: 100, y: 100, width: 200, height: 100 }
  const to = { x: 0, y: 0, width: 400, height: 100 }

  it('stretches a block without touching its font', () => {
    const next = transformMarkdown(block(), from, to)
    expect(next).toMatchObject({ x: 0, y: 0, width: 400, height: 100, fontSize: 12 })
  })

  it('scales a formula as a whole, font included', () => {
    const f = block({ kind: 'formula', fontSize: 20 })
    const next = transformMarkdown(f, from, { x: 100, y: 100, width: 400, height: 200 })
    expect(next).toMatchObject({ width: 400, height: 200, fontSize: 40 })
  })
})

describe('geometry', () => {
  it('hits only inside the box (plus the radius)', () => {
    expect(hitsMarkdown(block(), [150, 150], [150, 150], 0)).toBe(true)
    expect(hitsMarkdown(block(), [50, 50], [50, 50], 4)).toBe(false)
    expect(hitsMarkdown(block(), [96, 150], [96, 150], 4)).toBe(true)
  })

  it('keeps a block upright when its middle is moved', () => {
    const next = mapMarkdownCenter(block(), ([x, y]) => [x + 10, y - 20])
    expect(next).toMatchObject({ x: 110, y: 80, width: 200, height: 100 })
  })

  it('drops boxes that are too small and clamps the rest to the page', () => {
    expect(boxFromCorners([10, 10], [20, 20], [600, 800])).toBeNull()
    expect(boxFromCorners([-50, 700], [900, 900], [600, 800])).toEqual({
      x: 0,
      y: 700,
      width: 600,
      height: 100,
    })
  })

  it('gives a Markdown page one block inside its margins', () => {
    expect(pageBlockBox([600, 800])).toEqual({ x: 36, y: 36, width: 528, height: 728 })
  })
})

describe('lasso', () => {
  it('selects, bounds and transforms a block like other objects', () => {
    const b = block()
    expect(objectsBounds([b])).toEqual({ x: 100, y: 100, width: 200, height: 100 })
    expect(objectAt([b], [150, 150], 2)).toBe(b)
    expect(
      objectsInPolygon(
        [b],
        [
          [90, 90],
          [310, 90],
          [310, 210],
          [90, 210],
        ],
      ),
    ).toEqual([b])
    const [moved] = transformObjects(
      [b],
      { x: 100, y: 100, width: 200, height: 100 },
      { x: 120, y: 100, width: 200, height: 100 },
    )
    expect(moved).toMatchObject({ x: 120, width: 200 })
  })
})

describe('board validation', () => {
  const raw = (object: Record<string, unknown>): unknown => ({
    schemaVersion: 1,
    pages: [{ id: 'p', type: 'blank', template: 'plain', size: [400, 300], rotation: 0 }],
    objects: [object],
  })

  it('round-trips a block', () => {
    const b = block()
    expect(parseBoard(raw({ ...b })).objects).toEqual([b])
    expect(createEmptyBoard().objects).toEqual([])
  })

  it('rejects a block with a bad kind, size or text', () => {
    expect(() => parseBoard(raw({ ...block(), kind: 'poster' }))).toThrow(/kind/)
    expect(() => parseBoard(raw({ ...block(), width: 0 }))).toThrow(/width/)
    expect(() => parseBoard(raw({ ...block(), markdown: 3 }))).toThrow(/markdown/)
  })
})
