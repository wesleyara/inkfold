/**
 * Open notebooks, kept in the main process.
 *
 * The renderer edits the board; the main process keeps each notebook's source PDFs and its path,
 * so autosave only sends `board.json` over IPC, not the PDFs again.
 */

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type {
  NotebookFileResult,
  NotebookHandle,
  OpenNotebookResult,
  SaveNotebookResult,
} from '@shared/ipc'
import {
  createEmptyBoard,
  NotebookFormatError,
  parseBoard,
  type Board,
  type NotebookErrorCode,
} from '@shared/notebook'
import { writeFileAtomic } from './atomic-write'
import { compactSources, type CompactionCache } from './compact-sources'
import { decodeNotebook, encodeNotebook, sha256 } from './notebook-archive'

interface Session {
  path: string | null
  /** Whole source PDFs: the file only gets the used pages, but undo can bring others back. */
  sources: Map<string, Uint8Array>
  /** Picture bytes by hash: undo can bring back an image whose asset was unused for a while. */
  assets: Map<string, Uint8Array>
  compacted: CompactionCache
  /** Saves of one notebook run one after the other, in call order. */
  queue: Promise<unknown>
}

export interface NotebookServiceDeps {
  /** Called after a notebook is opened or saved at `path` (updates the recent list). */
  onUsed?: (path: string) => Promise<void> | void
  writeFile?: (path: string, data: Uint8Array) => Promise<void>
}

function readErrorCode(error: unknown): NotebookErrorCode {
  if (error instanceof NotebookFormatError) return error.code
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'not-found'
  if (code === 'EISDIR') return 'corrupt'
  return 'unreadable'
}

export function createNotebookService(deps: NotebookServiceDeps = {}) {
  const sessions = new Map<string, Session>()
  const write = deps.writeFile ?? ((path, data) => writeFileAtomic(path, data))

  function register(
    path: string | null,
    board: Board,
    sources: Map<string, Uint8Array>,
    assets: Map<string, Uint8Array> = new Map(),
  ) {
    const id = randomUUID()
    sessions.set(id, { path, sources, assets, compacted: new Map(), queue: Promise.resolve() })
    const handle: NotebookHandle = {
      id,
      path,
      board,
      sources: Object.fromEntries(sources),
      assets: Object.fromEntries(assets),
    }
    return handle
  }

  return {
    create(): NotebookHandle {
      return register(null, createEmptyBoard(), new Map())
    },

    async open(path: string): Promise<OpenNotebookResult> {
      try {
        const { board, sources, assets } = decodeNotebook(new Uint8Array(await readFile(path)))
        await deps.onUsed?.(path)
        return { ok: true, notebook: register(path, board, sources, assets) }
      } catch (error) {
        return { ok: false, error: readErrorCode(error), path }
      }
    },

    /** Path the notebook is saved at, or `null` if it was never saved. */
    pathOf(id: string): string | null {
      return sessions.get(id)?.path ?? null
    },

    /** Validates the board, writes the compacted archive atomically and remembers `path`. */
    save(id: string, rawBoard: Board, path: string): Promise<SaveNotebookResult> {
      const session = sessions.get(id)
      if (!session) return Promise.resolve({ ok: false, message: `Unknown notebook ${id}` })
      const run = session.queue.then(async (): Promise<SaveNotebookResult> => {
        try {
          const board = parseBoard(rawBoard)
          const contents = await compactSources(
            board,
            session.sources,
            session.compacted,
            session.assets,
          )
          await write(path, encodeNotebook(contents))
          session.path = path
          await deps.onUsed?.(path)
          return { ok: true, path }
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : String(error) }
        }
      })
      session.queue = run
      return run
    },

    /**
     * Runs `move`, which renames or trashes the file at `path`, after the pending saves of the
     * notebooks open from it, then points them at the new path (`null`: the file is gone).
     */
    async relocate(
      path: string,
      move: () => Promise<NotebookFileResult>,
      keepPath: boolean,
    ): Promise<NotebookFileResult> {
      const open = [...sessions.values()].filter((session) => session.path === path)
      const run = Promise.all(open.map((session) => session.queue)).then(async () => {
        const result = await move()
        if (result.ok) {
          for (const session of open) session.path = keepPath ? result.path : null
        }
        return result
      })
      for (const session of open) session.queue = run.catch(() => {})
      return run
    },

    close(id: string): void {
      sessions.delete(id)
    },

    /** Copies picture bytes into a session and returns their SHA-256 hash (one copy per hash). */
    addAsset(id: string, bytes: Uint8Array): string {
      const session = sessions.get(id)
      if (!session) throw new Error(`Unknown notebook ${id}`)
      const hash = sha256(bytes)
      if (!session.assets.has(hash)) session.assets.set(hash, new Uint8Array(bytes))
      return hash
    },

    /**
     * Copies PDF bytes into a session (used by PDF import) and returns their SHA-256 hash, the
     * key the board's source uses. Adding the same PDF twice keeps one copy.
     */
    addSource(id: string, bytes: Uint8Array): string {
      const session = sessions.get(id)
      if (!session) throw new Error(`Unknown notebook ${id}`)
      const hash = sha256(bytes)
      if (!session.sources.has(hash)) session.sources.set(hash, new Uint8Array(bytes))
      return hash
    },
  }
}

export type NotebookService = ReturnType<typeof createNotebookService>
