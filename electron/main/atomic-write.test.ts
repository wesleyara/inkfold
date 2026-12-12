import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeFileAtomic, type AtomicFs } from './atomic-write'

let dir: string
let target: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'inkfold-atomic-'))
  target = join(dir, 'notes.inkfold')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

const realFs: AtomicFs = {
  open: (path, flags) => fsp.open(path, flags),
  rename: fsp.rename,
  unlink: fsp.unlink,
  mkdir: fsp.mkdir,
}

describe('writeFileAtomic', () => {
  it('creates the file and its folder, leaving no temp file behind', async () => {
    const nested = join(dir, 'a', 'b', 'notes.inkfold')
    await writeFileAtomic(nested, 'hello')
    expect(readFileSync(nested, 'utf8')).toBe('hello')
    expect(readdirSync(join(dir, 'a', 'b'))).toEqual(['notes.inkfold'])
  })

  it('replaces an existing file', async () => {
    writeFileSync(target, 'old')
    await writeFileAtomic(target, new Uint8Array([110, 101, 119]))
    expect(readFileSync(target, 'utf8')).toBe('new')
  })

  it('keeps the previous file when the write crashes halfway', async () => {
    writeFileSync(target, 'previous content')
    const crashing: AtomicFs = {
      ...realFs,
      open: async (path, flags) => {
        const handle = await fsp.open(path, flags)
        return {
          // half of the data reaches the temp file, then the "power goes out"
          writeFile: async (data) => {
            await handle.writeFile(String(data).slice(0, 3))
            throw new Error('EIO: crash during write')
          },
          sync: () => handle.sync(),
          close: () => handle.close(),
        }
      },
    }
    await expect(writeFileAtomic(target, 'brand new content', crashing)).rejects.toThrow('EIO')
    expect(readFileSync(target, 'utf8')).toBe('previous content')
    expect(readdirSync(dir)).toEqual(['notes.inkfold'])
  })

  it('keeps the previous file when the final rename fails', async () => {
    writeFileSync(target, 'previous content')
    const failingRename: AtomicFs = {
      ...realFs,
      rename: async () => {
        throw new Error('EXDEV: rename failed')
      },
    }
    await expect(writeFileAtomic(target, 'brand new', failingRename)).rejects.toThrow('EXDEV')
    expect(readFileSync(target, 'utf8')).toBe('previous content')
    expect(readdirSync(dir)).toEqual(['notes.inkfold'])
  })

  it('ignores a temp file left over by an earlier crash', async () => {
    writeFileSync(join(dir, '.notes.inkfold.deadbeef.tmp'), 'half')
    await writeFileAtomic(target, 'complete')
    expect(readFileSync(target, 'utf8')).toBe('complete')
  })
})
