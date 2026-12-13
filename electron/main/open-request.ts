/** Finds the notebook the system asked to open (double click, "Open with") in the command line. */

import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ArgvContext {
  /** Folder that relative paths are relative to. */
  cwd: string
  /** Started as `electron <app>`, so the first path is the app itself, not a document. */
  defaultApp?: boolean
  isFile?: (path: string) => boolean
}

const isRegularFile = (path: string): boolean => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Linux desktop entries with `%U` may pass `file://` URLs instead of paths. */
function toPath(argument: string): string | null {
  if (!argument.startsWith('file:')) return argument
  try {
    return fileURLToPath(argument)
  } catch {
    return null
  }
}

/**
 * The first argument that names an existing file, as an absolute path. The extension is not
 * required: the system also recognizes a notebook by its content.
 */
export function notebookFromArgv(argv: readonly string[], context: ArgvContext): string | null {
  const { cwd, defaultApp = false, isFile = isRegularFile } = context
  // Chromium and test tools add switches anywhere in the list.
  const positional = argv.slice(1).filter((argument) => !argument.startsWith('-'))
  if (defaultApp) positional.shift()
  for (const argument of positional) {
    const path = toPath(argument)
    if (!path) continue
    const absolute = resolve(cwd, path)
    if (isFile(absolute)) return absolute
  }
  return null
}
