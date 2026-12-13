// @vitest-environment node
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { notebookFromArgv } from './open-request'

const cwd = resolve('/work')
const file = resolve(cwd, 'notes.inkfold')
const isFile = (path: string): boolean => path === file
const parse = (argv: string[], defaultApp = false): string | null =>
  notebookFromArgv(argv, { cwd, defaultApp, isFile })

describe('notebookFromArgv', () => {
  it('finds the file passed to the installed app', () => {
    expect(parse(['/opt/inkfold', file])).toBe(file)
  })

  it('resolves relative paths and file URLs', () => {
    expect(parse(['inkfold', 'notes.inkfold'])).toBe(file)
    expect(parse(['inkfold', pathToFileURL(file).href])).toBe(file)
  })

  it('ignores switches and the app path in development', () => {
    expect(parse(['electron', '--inspect=0', '.', '--no-sandbox', file], true)).toBe(file)
    expect(parse(['electron', file], true)).toBeNull()
  })

  it('takes any existing file, and nothing else', () => {
    expect(notebookFromArgv(['app', 'untitled'], { cwd, isFile: () => true })).toBe(
      resolve(cwd, 'untitled'),
    )
    expect(parse(['inkfold', 'missing.inkfold'])).toBeNull()
    expect(parse(['inkfold', 'file://%zz'])).toBeNull()
    expect(parse(['inkfold'])).toBeNull()
  })
})
