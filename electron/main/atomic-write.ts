import { randomBytes } from 'node:crypto'
import * as fsp from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** The file system calls `writeFileAtomic` needs; injectable so tests can simulate crashes. */
export interface AtomicFs {
  open: (
    path: string,
    flags: string,
  ) => Promise<{
    writeFile: (data: Uint8Array | string) => Promise<void>
    sync: () => Promise<void>
    close: () => Promise<void>
  }>
  rename: (from: string, to: string) => Promise<void>
  unlink: (path: string) => Promise<void>
  mkdir: (path: string, options: { recursive: true }) => Promise<unknown>
}

const nodeFs: AtomicFs = {
  open: (path, flags) => fsp.open(path, flags),
  rename: fsp.rename,
  unlink: fsp.unlink,
  mkdir: fsp.mkdir,
}

/** Temp file next to the target (same folder, so the final rename stays on one file system). */
export function tempPathFor(target: string): string {
  return join(dirname(target), `.${basename(target)}.${randomBytes(4).toString('hex')}.tmp`)
}

/**
 * Writes `data` to `target` so that the target is always either the old or the new content:
 * the bytes go to a temp file in the same folder, are flushed to disk, and the temp file is then
 * renamed over the target. If anything fails the temp file is removed and the old file is kept.
 */
export async function writeFileAtomic(
  target: string,
  data: Uint8Array | string,
  fs: AtomicFs = nodeFs,
): Promise<void> {
  await fs.mkdir(dirname(target), { recursive: true })
  const tmp = tempPathFor(target)
  try {
    const handle = await fs.open(tmp, 'wx')
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.rename(tmp, target)
  } catch (error) {
    await fs.unlink(tmp).catch(() => {})
    throw error
  }
  // Persist the rename itself. Not supported for folders on Windows, where it is not needed.
  await fs
    .open(dirname(target), 'r')
    .then(async (dir) => {
      await dir.sync().catch(() => {})
      await dir.close()
    })
    .catch(() => {})
}
