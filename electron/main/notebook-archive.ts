/** Encoding and decoding of the `.inkfold` ZIP archive. Pure: no file system access. */

import { createHash } from 'node:crypto'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { NOTEBOOK_MIME_TYPE, NotebookFormatError, parseBoard, type Board } from '@shared/notebook'

/** First entry, stored uncompressed, so the system can tell the type from the file's first bytes. */
export const MIMETYPE_ENTRY = 'mimetype'
export const BOARD_ENTRY = 'board.json'
export const sourceEntry = (hash: string): string => `sources/${hash}.pdf`

export interface NotebookContents {
  board: Board
  /** Source PDF bytes keyed by SHA-256 hash. */
  sources: Map<string, Uint8Array>
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Builds the archive. Only sources referenced by `board.sources` are written; a referenced
 * source with no bytes is a programming error and throws.
 */
export function encodeNotebook({ board, sources }: NotebookContents): Uint8Array {
  const entries: Zippable = {
    // Must stay first and uncompressed: the MIME magic rule reads it at a fixed offset.
    [MIMETYPE_ENTRY]: [strToU8(NOTEBOOK_MIME_TYPE), { level: 0 }],
    [BOARD_ENTRY]: [strToU8(`${JSON.stringify(board, null, 2)}\n`), { level: 6 }],
  }
  for (const source of board.sources) {
    const bytes = sources.get(source.hash)
    if (!bytes) throw new Error(`Missing bytes for source ${source.hash}`)
    // PDFs are already compressed: store them as they are.
    entries[sourceEntry(source.hash)] = [bytes, { level: 0 }]
  }
  return zipSync(entries)
}

/** Reads and validates an archive. Throws `NotebookFormatError` for anything unusable. */
export function decodeNotebook(bytes: Uint8Array): NotebookContents {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new NotebookFormatError('corrupt', 'Not a valid ZIP archive')
  }

  const boardBytes = files[BOARD_ENTRY]
  if (!boardBytes) throw new NotebookFormatError('corrupt', 'board.json is missing')

  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(boardBytes))
  } catch {
    throw new NotebookFormatError('corrupt', 'board.json is not valid JSON')
  }

  const board = parseBoard(raw)
  const sources = new Map<string, Uint8Array>()
  for (const source of board.sources) {
    const pdf = files[sourceEntry(source.hash)]
    if (!pdf) throw new NotebookFormatError('corrupt', `Source ${source.hash} is missing`)
    if (sha256(pdf) !== source.hash) {
      throw new NotebookFormatError('corrupt', `Source ${source.hash} does not match its hash`)
    }
    sources.set(source.hash, pdf)
  }
  return { board, sources }
}
