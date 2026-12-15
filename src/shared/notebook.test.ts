import { describe, expect, it } from 'vitest'
import {
  createEmptyBoard,
  CURRENT_SCHEMA_VERSION,
  migrateBoard,
  NotebookFormatError,
  notebookName,
  parseBoard,
  type Board,
  type Migration,
} from './notebook'

const HASH = 'a'.repeat(64)

function sampleBoard(): Board {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources: [{ id: 's1', hash: HASH, name: 'exam.pdf', pageCount: 3 }],
    pages: [
      { id: 'p1', type: 'pdf', source: 's1', sourcePage: 2, rotation: 90 },
      { id: 'p2', type: 'blank', template: 'grid', size: [595.28, 841.89], rotation: 0 },
    ],
    objects: [
      {
        id: 'o1',
        type: 'stroke',
        page: 'p1',
        tool: 'pen',
        color: '#2c55c9',
        width: 2.5,
        points: [
          [10.5, 20.25, 0.5],
          [11, 21, 0.75],
        ],
      },
      { id: 'o2', type: 'sticker', page: 'p2', emoji: '★' },
    ],
    tags: [{ id: 't1', name: 'Review', color: '#ff0000' }],
    preferences: { tool: 'pen' },
  }
}

function errorOf(fn: () => unknown): NotebookFormatError {
  try {
    fn()
  } catch (error) {
    if (error instanceof NotebookFormatError) return error
    throw error
  }
  throw new Error('expected a NotebookFormatError')
}

describe('parseBoard', () => {
  it('accepts a valid board and round-trips it through JSON unchanged', () => {
    const board = sampleBoard()
    expect(parseBoard(JSON.parse(JSON.stringify(board)))).toEqual(board)
  })

  it('accepts an empty board', () => {
    expect(parseBoard(createEmptyBoard())).toEqual(createEmptyBoard())
  })

  it('fills optional collections and drops unknown top-level keys', () => {
    expect(parseBoard({ schemaVersion: 1, extra: true })).toEqual(createEmptyBoard())
  })

  it('keeps objects of unknown kinds with all their fields', () => {
    expect(parseBoard(sampleBoard()).objects[1]).toEqual({
      id: 'o2',
      type: 'sticker',
      page: 'p2',
      emoji: '★',
    })
  })

  it.each<[string, (b: Record<string, unknown> & Board) => void]>([
    ['not an object', (b) => Object.assign(b, { pages: 'nope' })],
    [
      'a page pointing to a missing source',
      (b) => ((b.pages[0] as { source: string }).source = 'x'),
    ],
    [
      'a page past the end of its source',
      (b) => ((b.pages[0] as { sourcePage: number }).sourcePage = 4),
    ],
    ['a bad rotation', (b) => ((b.pages[0] as { rotation: number }).rotation = 45)],
    ['an unknown page type', (b) => ((b.pages[1] as { type: string }).type = 'video')],
    ['a blank page without size', (b) => ((b.pages[1] as { size: unknown }).size = [0, 10])],
    [
      'a blank page with a bad background',
      (b) => ((b.pages[1] as { background?: string }).background = 'white'),
    ],
    ['a blank page with a bad spacing', (b) => ((b.pages[1] as { spacing?: number }).spacing = 0)],
    ['duplicated page ids', (b) => (b.pages[1]!.id = 'p1')],
    ['an object on a missing page', (b) => (b.objects[0]!.page = 'nope')],
    ['a stroke with a bad point', (b) => ((b.objects[0] as { points: unknown }).points = [[1, 2]])],
    ['a stroke with a bad color', (b) => ((b.objects[0] as { color: string }).color = 'blue')],
    ['a source with a bad hash', (b) => (b.sources[0]!.hash = 'xyz')],
    ['a tag without a color', (b) => ((b.tags[0] as { color?: string }).color = undefined)],
    ['preferences that are not an object', (b) => Object.assign(b, { preferences: [] })],
  ])('rejects %s as corrupt', (_label, change) => {
    const board = sampleBoard() as Record<string, unknown> & Board
    change(board)
    expect(errorOf(() => parseBoard(board)).code).toBe('corrupt')
  })

  it('keeps the paper color and spacing of a blank page', () => {
    const board = sampleBoard() as Board
    Object.assign(board.pages[1]!, { background: '#fff8e1', spacing: 15 })
    expect(parseBoard(board).pages[1]).toMatchObject({ background: '#fff8e1', spacing: 15 })
  })

  it('rejects data that is not an object', () => {
    expect(errorOf(() => parseBoard(null)).code).toBe('corrupt')
    expect(errorOf(() => parseBoard([])).code).toBe('corrupt')
  })
})

describe('migrateBoard', () => {
  const migrations: Record<number, Migration> = {
    // v1 -> v2: `pages` renamed from `sheets`
    1: ({ sheets, ...rest }) => ({ ...rest, pages: sheets }),
    // v2 -> v3: tag colors become uppercase
    2: (b) => ({
      ...b,
      tags: (b['tags'] as { color: string }[]).map((t) => ({ ...t, color: t.color.toUpperCase() })),
    }),
  }

  it('applies every step in order up to the target version', () => {
    const old = { schemaVersion: 1, sheets: [{ id: 'p' }], tags: [{ color: '#abcdef' }] }
    expect(migrateBoard(old, migrations, 3)).toEqual({
      schemaVersion: 3,
      pages: [{ id: 'p' }],
      tags: [{ color: '#ABCDEF' }],
    })
    // the input is left untouched
    expect(old).toEqual({ schemaVersion: 1, sheets: [{ id: 'p' }], tags: [{ color: '#abcdef' }] })
  })

  it('returns current boards as they are', () => {
    const board = { schemaVersion: 3, pages: [] }
    expect(migrateBoard(board, migrations, 3)).toBe(board)
  })

  it('reports a newer schema as newer-version', () => {
    expect(errorOf(() => migrateBoard({ schemaVersion: 4 }, migrations, 3)).code).toBe(
      'newer-version',
    )
    expect(errorOf(() => parseBoard({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 })).code).toBe(
      'newer-version',
    )
  })

  it('reports a missing step or a missing version as corrupt', () => {
    expect(errorOf(() => migrateBoard({ schemaVersion: 1 }, {}, 2)).code).toBe('corrupt')
    expect(errorOf(() => migrateBoard({}, migrations, 3)).code).toBe('corrupt')
    expect(errorOf(() => migrateBoard({ schemaVersion: '1' }, migrations, 3)).code).toBe('corrupt')
  })
})

describe('notebookName', () => {
  it('strips folders and the extension', () => {
    expect(notebookName('/home/me/Notes/Physics.inkfold')).toBe('Physics')
    expect(notebookName('C:\\Users\\me\\Exam 1.INKFOLD')).toBe('Exam 1')
    expect(notebookName('plain')).toBe('plain')
  })
})

describe('shapes and text boxes', () => {
  const withObjects = (...objects: unknown[]): Record<string, unknown> => ({
    ...sampleBoard(),
    objects,
  })
  const shape = {
    id: 'sh',
    type: 'shape',
    page: 'p1',
    shape: 'curve',
    color: '#c0392b',
    width: 2.4,
    points: [
      [1, 2],
      [30, 40],
      [60, 5],
    ],
    closed: true,
  }
  const text = {
    id: 'tx',
    type: 'text',
    page: 'p2',
    x: 10,
    y: 20,
    width: 120,
    text: 'Answer: 42\nsecond line',
    font: 'serif',
    size: 14,
    color: '#1d2330',
  }

  it('reads them back as they were written', () => {
    const board = parseBoard(JSON.parse(JSON.stringify(withObjects(shape, text))))
    expect(board.objects).toEqual([shape, text])
  })

  it.each<[string, Record<string, unknown>]>([
    ['a shape of an unknown kind', { ...shape, shape: 'star' }],
    ['a rectangle with three points', { ...shape, shape: 'rect' }],
    ['a shape with a bad point', { ...shape, points: [[1], [2, 3]] }],
    ['a shape with a transparent color', { ...shape, color: '#c0392b80' }],
    ['a shape without width', { ...shape, width: 0 }],
    ['a closed flag that is not a boolean', { ...shape, closed: 'yes' }],
    ['a text without a font', { ...text, font: 'comic' }],
    ['a text with no size', { ...text, size: -1 }],
    ['a text without a string', { ...text, text: 5 }],
    ['a text with a box of no width', { ...text, width: 0 }],
  ])('rejects %s', (_name, object) => {
    expect(errorOf(() => parseBoard(withObjects(object))).code).toBe('corrupt')
  })
})

describe('crop objects', () => {
  const boardWith = (crop: Record<string, unknown>): unknown => ({
    schemaVersion: 1,
    sources: [{ id: 's', hash: 'a'.repeat(64), name: 'a.pdf', pageCount: 3 }],
    pages: [
      { id: 'p', type: 'blank', template: 'plain', size: [300, 200], rotation: 0 },
      { id: 'q', type: 'pdf', source: 's', sourcePage: 1, rotation: 0 },
    ],
    objects: [
      {
        id: 'c',
        type: 'crop',
        page: 'p',
        source: 's',
        sourcePage: 2,
        rect: [10, 20, 100, 50],
        x: 5,
        y: 6,
        width: 100,
        height: 50,
        ...crop,
      },
    ],
    tags: [],
    preferences: {},
  })

  it('reads a crop of a page of a source', () => {
    const { objects } = parseBoard(boardWith({}))
    expect(objects[0]).toEqual({
      id: 'c',
      type: 'crop',
      page: 'p',
      source: 's',
      sourcePage: 2,
      rect: [10, 20, 100, 50],
      x: 5,
      y: 6,
      width: 100,
      height: 50,
    })
  })

  it.each([
    ['an unknown source', { source: 'nope' }],
    ['a page past the end of the source', { sourcePage: 4 }],
    ['page zero', { sourcePage: 0 }],
    ['a fractional page', { sourcePage: 1.5 }],
    ['an empty region', { rect: [0, 0, 0, 10] }],
    ['a region of the wrong shape', { rect: [0, 0, 10] }],
    ['no placement', { x: undefined }],
    ['a placement without size', { width: 0 }],
  ])('refuses %s', (_name, patch) => {
    expect(() => parseBoard(boardWith(patch))).toThrow(NotebookFormatError)
  })
})

describe('image objects', () => {
  const asset = 'c'.repeat(64)
  const boardWith = (image: Record<string, unknown>): unknown => ({
    schemaVersion: 1,
    sources: [],
    pages: [{ id: 'p', type: 'blank', template: 'plain', size: [300, 200], rotation: 0 }],
    objects: [
      {
        id: 'i',
        type: 'image',
        page: 'p',
        asset,
        mime: 'image/png',
        x: 5,
        y: 6,
        width: 100,
        height: 50,
        ...image,
      },
    ],
    tags: [],
    preferences: {},
  })

  it('reads a picture, with no rotation unless it is turned', () => {
    expect(parseBoard(boardWith({})).objects[0]).toEqual({
      id: 'i',
      type: 'image',
      page: 'p',
      asset,
      mime: 'image/png',
      x: 5,
      y: 6,
      width: 100,
      height: 50,
    })
    expect(parseBoard(boardWith({ rotation: 270 })).objects[0]).toMatchObject({ rotation: 270 })
    expect(parseBoard(boardWith({ rotation: 0 })).objects[0]).not.toHaveProperty('rotation')
  })

  it.each([
    ['an asset that is not a hash', { asset: 'nope' }],
    ['a format that is not a picture', { mime: 'application/pdf' }],
    ['no placement', { x: undefined }],
    ['a box without size', { height: 0 }],
    ['a rotation that is not a quarter turn', { rotation: 45 }],
  ])('refuses %s', (_name, patch) => {
    expect(errorOf(() => parseBoard(boardWith(patch))).code).toBe('corrupt')
  })
})
