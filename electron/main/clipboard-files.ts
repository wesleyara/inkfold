/**
 * Files copied in a file manager reach the clipboard as paths, not pixels: a `text/uri-list` (KDE,
 * most Linux managers, also set by GNOME), GNOME's `x-special/gnome-copied-files` (a `copy` or
 * `cut` line, then the URIs) or plain `file://` lines. These helpers turn that text into paths.
 */

import { extname } from 'node:path'

/** Extensions of the pictures the app takes; the bytes are checked again when they are placed. */
const PICTURE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg'])

/** The local paths of the `file:` URIs in `text`, in order; anything else is ignored. */
export function pathsFromUris(text: string): string[] {
  const paths: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const uri = line.trim()
    if (!/^file:\/\//i.test(uri)) continue
    let path = uri.replace(/^file:\/\/(localhost)?/i, '')
    try {
      path = decodeURIComponent(path)
    } catch {
      continue
    }
    // `file:///C:/x.png` leaves `/C:/x.png`.
    if (/^\/[A-Za-z]:[\\/]/.test(path)) path = path.slice(1)
    if (path) paths.push(path)
  }
  return paths
}

/**
 * The paths among `paths` whose extension is a picture format, each once: file managers put the
 * same files on the clipboard in several formats, and each of them is read.
 */
export const picturePaths = (paths: readonly string[]): string[] => [
  ...new Set(paths.filter((path) => PICTURE_EXTENSIONS.has(extname(path).toLowerCase()))),
]
