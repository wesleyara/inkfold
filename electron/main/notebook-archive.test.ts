import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  CURRENT_SCHEMA_VERSION,
  NOTEBOOK_MIME_TYPE,
  NotebookFormatError,
  type Board,
} from '@shared/notebook'
import { decodeNotebook, encodeNotebook, sha256, sourceEntry } from './notebook-archive'

const pdf = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, '../../tests/fixtures/sample-a.pdf')),
)
const hash = sha256(pdf)

function board(): Board {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sources: [{ id: 's1', hash, name: 'sample-a.pdf', pageCount: 1 }],
    pages: [
      { id: 'p1', type: 'pdf', source: 's1', sourcePage: 1, rotation: 0 },
      { id: 'p2', type: 'blank', template: 'lined', size: [612, 792], rotation: 180 },
    ],
    objects: [
      {
        id: 'o1',
        type: 'stroke',
        page: 'p2',
        tool: 'highlighter',
        color: '#ffcc0080',
        width: 12,
        points: [
          [0.1, 0.2, 0.3],
          [100.123456, 200.654321, 1],
        ],
      },
    ],
    tags: [],
    preferences: {},
  }
}

const codeOf = (bytes: Uint8Array): string => {
  try {
    decodeNotebook(bytes)
  } catch (error) {
    if (error instanceof NotebookFormatError) return error.code
    throw error
  }
  return 'ok'
}

describe('notebook archive', () => {
  it('round-trips the board and its source PDFs exactly', () => {
    const bytes = encodeNotebook({ board: board(), sources: new Map([[hash, pdf]]) })
    const decoded = decodeNotebook(bytes)
    expect(decoded.board).toEqual(board())
    expect(decoded.sources.get(hash)).toEqual(pdf)
  })

  it('lays the archive out as mimetype, board.json and sources/<hash>.pdf', () => {
    const extra = new Uint8Array([1, 2, 3])
    const files = unzipSync(
      encodeNotebook({
        board: board(),
        sources: new Map([
          [hash, pdf],
          [sha256(extra), extra],
        ]),
      }),
    )
    // unreferenced sources are not written
    expect(Object.keys(files).sort()).toEqual(['board.json', 'mimetype', sourceEntry(hash)])
  })

  it('writes `mimetype` first, uncompressed, where the MIME magic rule reads it', () => {
    const bytes = Buffer.from(encodeNotebook({ board: board(), sources: new Map([[hash, pdf]]) }))
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04')
    expect(bytes.readUInt16LE(8)).toBe(0) // stored
    expect(bytes.readUInt16LE(26)).toBe(8) // name length
    expect(bytes.readUInt16LE(28)).toBe(0) // no extra field
    expect(bytes.subarray(30, 38 + NOTEBOOK_MIME_TYPE.length).toString()).toBe(
      `mimetype${NOTEBOOK_MIME_TYPE}`,
    )
  })

  it('opens an archive without the `mimetype` entry, as older builds wrote it', () => {
    const files = unzipSync(encodeNotebook({ board: board(), sources: new Map([[hash, pdf]]) }))
    delete files['mimetype']
    expect(codeOf(zipSync(files))).toBe('ok')
  })

  it('refuses to write a board whose source bytes are missing', () => {
    expect(() => encodeNotebook({ board: board(), sources: new Map() })).toThrow(/Missing bytes/)
  })

  it('reports garbage, missing or broken entries as corrupt', () => {
    const json = (value: unknown) => strToU8(JSON.stringify(value))
    expect(codeOf(new Uint8Array([1, 2, 3, 4]))).toBe('corrupt')
    expect(codeOf(zipSync({ 'other.txt': strToU8('hi') }))).toBe('corrupt')
    expect(codeOf(zipSync({ 'board.json': strToU8('{not json') }))).toBe('corrupt')
    expect(codeOf(zipSync({ 'board.json': json({ schemaVersion: 1, pages: 3 }) }))).toBe('corrupt')
    // source listed but not in the archive
    expect(codeOf(zipSync({ 'board.json': json(board()) }))).toBe('corrupt')
    // source present but altered
    const tampered = pdf.slice()
    tampered.set([(tampered.at(-2) ?? 0) ^ 0xff], tampered.length - 2)
    expect(codeOf(zipSync({ 'board.json': json(board()), [sourceEntry(hash)]: tampered }))).toBe(
      'corrupt',
    )
  })

  it('reports a newer schema as newer-version', () => {
    const newer = { ...board(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }
    expect(
      codeOf(zipSync({ 'board.json': strToU8(JSON.stringify(newer)), [sourceEntry(hash)]: pdf })),
    ).toBe('newer-version')
  })
})
