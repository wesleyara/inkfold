/**
 * What the start screen does with a recent notebook's file. The renderer only names a path, so
 * every action is limited to the files that are in the recent list.
 */

import type { NotebookFileResult } from '@shared/ipc'
import { duplicateNotebookFile, failure, renameNotebookFile } from './notebook-files'
import type { NotebookService } from './notebook-service'
import type { RecentsStore } from './recents'

export interface RecentActionsDeps {
  recents: RecentsStore
  notebooks: Pick<NotebookService, 'relocate'>
  /** Moves a file to the system trash. */
  trash: (path: string) => Promise<void>
  reveal: (path: string) => void
  copy: (text: string) => void
}

const NOT_LISTED: NotebookFileResult = { ok: false, error: 'not-found' }

export function createRecentActions({ recents, notebooks, ...system }: RecentActionsDeps) {
  const listed = async (path: string): Promise<boolean> =>
    (await recents.list()).some((entry) => entry.path === path)

  return {
    async reveal(path: string): Promise<void> {
      if (await listed(path)) system.reveal(path)
    },
    async copyPath(path: string): Promise<void> {
      if (await listed(path)) system.copy(path)
    },
    async rename(path: string, name: string): Promise<NotebookFileResult> {
      if (!(await listed(path))) return NOT_LISTED
      const result = await notebooks.relocate(path, () => renameNotebookFile(path, name), true)
      if (result.ok) await recents.rename(path, result.path)
      return result
    },
    async duplicate(path: string, copyName: string): Promise<NotebookFileResult> {
      if (!(await listed(path))) return NOT_LISTED
      const result = await duplicateNotebookFile(path, copyName)
      if (result.ok) await recents.addCopy(path, result.path)
      return result
    },
    /** Only ever to the trash: a system that cannot do that keeps the file. */
    async trash(path: string): Promise<NotebookFileResult> {
      if (!(await listed(path))) return NOT_LISTED
      const result = await notebooks.relocate(
        path,
        () => system.trash(path).then(() => ({ ok: true as const, path }), failure),
        false,
      )
      if (result.ok) await recents.remove(path)
      return result
    },
  }
}
