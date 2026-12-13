/** Rules for a notebook's file name, shared by the rename dialog and the main process. */

export type NotebookNameError = 'empty' | 'invalid'

/** Leaves room for the extension and the temp file suffix within the usual 255 byte limit. */
const MAX_NAME_BYTES = 200

/** Characters some system refuses in file names; applied everywhere, so notebooks can travel. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/

/** Device names Windows reserves, with or without an extension. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i

/** The name as it goes into the file name: trimmed, without a typed `.inkfold`. */
export function cleanNotebookName(input: string): string {
  return input
    .trim()
    .replace(/\.inkfold$/i, '')
    .trim()
}

export function validateNotebookName(input: string): NotebookNameError | null {
  const name = cleanNotebookName(input)
  if (!name) return 'empty'
  if (FORBIDDEN.test(name) || RESERVED.test(name)) return 'invalid'
  // A leading dot hides the file; Windows drops a trailing one.
  if (name.startsWith('.') || name.endsWith('.')) return 'invalid'
  return new TextEncoder().encode(name).length > MAX_NAME_BYTES ? 'invalid' : null
}
