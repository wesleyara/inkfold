import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as {
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
}

describe('packaging', () => {
  // Renderer-only and bundled by Vite; as a dependency it drags the native @napi-rs/canvas
  // into the installers (see docs/release.md, "What goes into the package").
  it('keeps pdfjs-dist out of the packaged dependencies', () => {
    expect(pkg.dependencies).not.toHaveProperty('pdfjs-dist')
    expect(pkg.devDependencies).toHaveProperty('pdfjs-dist')
  })
})
