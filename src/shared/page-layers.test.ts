import { describe, expect, it } from 'vitest'
import { createEmptyBoard, parseBoard, type NotebookPage, type StrokeObject } from './notebook'
import { isOnLayer, nextLayerId, pageLayers, shownObjects } from './page-layers'
import { reorderObjects } from './layers'

const page = (layers?: NotebookPage['layers']): NotebookPage => ({
  id: 'p',
  type: 'blank',
  template: 'plain',
  size: [100, 100],
  rotation: 0,
  ...(layers ? { layers } : {}),
})

const stroke = (id: string, layer?: string): StrokeObject => ({
  id,
  type: 'stroke',
  page: 'p',
  tool: 'pen',
  color: '#000000',
  width: 1,
  points: [[0, 0, 0.5]],
  ...(layer ? { layer } : {}),
})

describe('shownObjects', () => {
  const layered = page([{ id: 'layer-1' }, { id: 'layer-2' }])
  const objects = [stroke('top', 'layer-2'), stroke('bottom')]

  it('keeps the list of a page without layers', () => {
    expect(shownObjects(page(), objects)).toBe(objects)
  })

  it('draws lower layers first', () => {
    expect(shownObjects(layered, objects).map((o) => o.id)).toEqual(['bottom', 'top'])
  })

  it('leaves hidden layers out unless asked for', () => {
    const hidden = page([{ id: 'layer-1', hidden: true }, { id: 'layer-2' }])
    expect(shownObjects(hidden, objects).map((o) => o.id)).toEqual(['top'])
    expect(shownObjects(hidden, objects, true).map((o) => o.id)).toEqual(['bottom', 'top'])
  })

  it('treats an object without a layer as on the default one', () => {
    expect(isOnLayer(layered, stroke('a'), 'layer-1')).toBe(true)
    expect(pageLayers(page())).toEqual([{ id: 'layer-1' }])
    expect(nextLayerId([{ id: 'layer-2' }])).toBe('layer-3')
  })
})

describe('layers in board.json', () => {
  const raw = (pageExtra: object, layer?: string): object => ({
    schemaVersion: 2,
    pages: [{ ...page(), ...pageExtra }],
    objects: [stroke('s', layer)],
  })

  it('opens a version 1 board with its content on the single default layer', () => {
    const board = parseBoard({ schemaVersion: 1, pages: [page()], objects: [stroke('s')] })
    expect(board.schemaVersion).toBe(createEmptyBoard().schemaVersion)
    expect(pageLayers(board.pages[0]!)).toHaveLength(1)
    expect(shownObjects(board.pages[0]!, board.objects)).toHaveLength(1)
  })

  it('keeps layers and what is on them', () => {
    const layers = [{ id: 'layer-1' }, { id: 'layer-2', name: 'Answers', hidden: true }]
    const board = parseBoard(raw({ layers }, 'layer-2'))
    expect(board.pages[0]!.layers).toEqual(layers)
    expect(board.objects[0]!.layer).toBe('layer-2')
  })

  it('moves an object of a missing layer to one the page has', () => {
    expect(parseBoard(raw({}, 'gone')).objects[0]!.layer).toBeUndefined()
    const board = parseBoard(raw({ layers: [{ id: 'layer-2' }] }, 'gone'))
    expect(board.objects[0]!.layer).toBe('layer-2')
  })
})

it('does not trade places with an object of another layer', () => {
  const objects = [stroke('a'), stroke('b', 'layer-2')]
  expect(reorderObjects(objects, new Set(['a']), 'forward')).toBe(objects)
})
