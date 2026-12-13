import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { duplicateNotebookFile, renameNotebookFile, type NotebookFilesFs } from './notebook-files'

let dir: string
let source: string
const file = (name: string): string => join(dir, name)
const read = (name: string): string => readFileSync(file(name), 'utf8')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-files-'))
  source = file('Physics.inkfold')
  writeFileSync(source, 'physics')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A drive such as FAT, which has no hard links. */
const noLinks: NotebookFilesFs = {
  ...fsp,
  link: () => Promise.reject(Object.assign(new Error('no links'), { code: 'EPERM' })),
}

describe.each([
  ['with hard links', fsp as NotebookFilesFs],
  ['without hard links', noLinks],
])('notebook files %s', (_label, fs) => {
  it('renames, keeping the extension', async () => {
    expect(await renameNotebookFile(source, ' Math.inkfold ', fs)).toEqual({
      ok: true,
      path: file('Math.inkfold'),
    })
    expect(readdirSync(dir)).toEqual(['Math.inkfold'])
    expect(read('Math.inkfold')).toBe('physics')
  })

  it('never replaces an existing file', async () => {
    writeFileSync(file('Math.inkfold'), 'math')
    expect(await renameNotebookFile(source, 'Math', fs)).toEqual({ ok: false, error: 'exists' })
    expect(read('Math.inkfold')).toBe('math')
    expect(read('Physics.inkfold')).toBe('physics')
  })

  it('duplicates, numbering the copy when the name is taken', async () => {
    const first = await duplicateNotebookFile(source, 'Physics (copy)', fs)
    const second = await duplicateNotebookFile(source, 'Physics (copy)', fs)
    expect(first).toEqual({ ok: true, path: file('Physics (copy).inkfold') })
    expect(second).toEqual({ ok: true, path: file('Physics (copy) 2.inkfold') })
    expect(read('Physics (copy) 2.inkfold')).toBe('physics')
    expect(readdirSync(dir)).toHaveLength(3)
  })
})

describe('notebook files', () => {
  it('refuses an invalid name and leaves the file alone', async () => {
    expect(await renameNotebookFile(source, '../escape')).toEqual({ ok: false, error: 'invalid' })
    expect(existsSync(source)).toBe(true)
  })

  it('renames a change of case where names ignore it', async () => {
    // As Windows and macOS see it: the new name already "exists" and is the file itself.
    const ignoresCase: NotebookFilesFs = {
      ...fsp,
      stat: (path) => fsp.stat(path.endsWith('PHYSICS.inkfold') ? source : path),
    }
    expect(await renameNotebookFile(source, 'PHYSICS', ignoresCase)).toEqual({
      ok: true,
      path: file('PHYSICS.inkfold'),
    })
    expect(readdirSync(dir)).toEqual(['PHYSICS.inkfold'])
  })

  it('reports a missing file', async () => {
    rmSync(source)
    expect(await renameNotebookFile(source, 'Math')).toEqual({ ok: false, error: 'not-found' })
    expect(await duplicateNotebookFile(source, 'Copy')).toEqual({ ok: false, error: 'not-found' })
    expect(readdirSync(dir)).toEqual([])
  })
})
