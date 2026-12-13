/**
 * Rename and duplicate of notebook files. Neither ever replaces an existing file: the new name is
 * claimed with a hard link (or an exclusive copy), which fails if it is taken.
 */

import * as fsp from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { NotebookFileResult } from '@shared/ipc'
import { NOTEBOOK_EXTENSION, notebookName } from '@shared/notebook'
import { cleanNotebookName, validateNotebookName } from '@shared/notebook-name'
import { tempPathFor } from './atomic-write'

/** How many "(name) 2", "(name) 3"... a duplicate tries before giving up. */
const MAX_COPIES = 100

/** The file system calls used here; injectable so tests can simulate drives without hard links. */
export interface NotebookFilesFs {
  link: typeof fsp.link
  unlink: typeof fsp.unlink
  rename: typeof fsp.rename
  copyFile: typeof fsp.copyFile
  stat: (path: string) => Promise<{ dev: number; ino: number; isFile(): boolean }>
}

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException)?.code

export function failure(error: unknown): NotebookFileResult {
  if (errorCode(error) === 'ENOENT') return { ok: false, error: 'not-found' }
  if (errorCode(error) === 'EEXIST') return { ok: false, error: 'exists' }
  return {
    ok: false,
    error: 'failed',
    message: error instanceof Error ? error.message : `${error}`,
  }
}

const pathFor = (source: string, name: string): string =>
  join(dirname(source), `${name}.${NOTEBOOK_EXTENSION}`)

/** Gives `from` the second name `to`, failing with EEXIST if `to` is taken. */
async function claim(from: string, to: string, fs: NotebookFilesFs): Promise<void> {
  try {
    await fs.link(from, to)
  } catch (error) {
    if (errorCode(error) === 'EEXIST' || errorCode(error) === 'ENOENT') throw error
    // No hard links here (FAT, some network drives).
    await fs.copyFile(from, to, fsp.constants.COPYFILE_EXCL)
  }
}

/** Renames the notebook file at `path` to `<name>.inkfold` in the same folder. */
export async function renameNotebookFile(
  path: string,
  rawName: string,
  fs: NotebookFilesFs = fsp,
): Promise<NotebookFileResult> {
  if (validateNotebookName(rawName)) return { ok: false, error: 'invalid' }
  const target = pathFor(path, cleanNotebookName(rawName))
  if (target === path) return { ok: true, path }
  try {
    const source = await fs.stat(path)
    const existing = await fs.stat(target).catch(() => null)
    // Where names ignore case (Windows, macOS), "physics" to "Physics" finds the file itself.
    const sameFile =
      existing !== null &&
      existing.dev === source.dev &&
      existing.ino === source.ino &&
      target.toLowerCase() === path.toLowerCase()
    if (sameFile) {
      await fs.rename(path, target)
    } else {
      await claim(path, target, fs)
      await fs.unlink(path).catch(async (error: unknown) => {
        // Keep one file, under the old name, rather than two.
        await fs.unlink(target).catch(() => {})
        throw error
      })
    }
    return { ok: true, path: target }
  } catch (error) {
    return failure(error)
  }
}

/**
 * Copies the notebook at `path` to `<copyName>.inkfold` next to it, adding a number if that name is
 * taken. `copyName` is translated by the renderer.
 */
export async function duplicateNotebookFile(
  path: string,
  copyName: string,
  fs: NotebookFilesFs = fsp,
): Promise<NotebookFileResult> {
  // A long or odd original name must not stop the copy.
  const base = validateNotebookName(copyName)
    ? `${notebookName(path).slice(0, 40)} 2`
    : cleanNotebookName(copyName)
  const temp = tempPathFor(path)
  try {
    // The copy appears under its final name only once complete.
    await fs.copyFile(path, temp, fsp.constants.COPYFILE_EXCL)
    for (let n = 1; n <= MAX_COPIES; n += 1) {
      const target = pathFor(path, n === 1 ? base : `${base} ${n}`)
      try {
        await claim(temp, target, fs)
        return { ok: true, path: target }
      } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error
      }
    }
    return { ok: false, error: 'exists' }
  } catch (error) {
    return failure(error)
  } finally {
    await fs.unlink(temp).catch(() => {})
  }
}
