import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTEBOOK_MIME_TYPE } from '../../src/shared/notebook'

const pkg = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as {
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
  license: string
  author: { name: string; email: string }
  homepage: string
}

describe('packaging', () => {
  // Renderer-only and bundled by Vite; as a dependency it drags the native @napi-rs/canvas
  // into the installers (see docs/release.md, "What goes into the package").
  it('keeps pdfjs-dist out of the packaged dependencies', () => {
    expect(pkg.dependencies).not.toHaveProperty('pdfjs-dist')
    expect(pkg.devDependencies).toHaveProperty('pdfjs-dist')
  })

  it('registers the notebook MIME type, with its magic rule and document icons', () => {
    const read = (file: string): string =>
      readFileSync(resolve(import.meta.dirname, '../..', file), 'utf8')
    const config = read('electron-builder.yml')
    const mime = read('resources/linux/inkfold-mime.xml')
    expect(config).toContain(`mimeTypes: [${NOTEBOOK_MIME_TYPE}]`)
    expect(mime).toContain(`<mime-type type="${NOTEBOOK_MIME_TYPE}">`)
    expect(mime).toContain(`value="mimetype${NOTEBOOK_MIME_TYPE}"`)
    // Windows takes the association's `icon` from resources/<icon>.ico.
    expect(config).toContain('icon: document')
    expect(existsSync(resolve(import.meta.dirname, '../../resources/document.ico'))).toBe(true)
    // Sources of the files the .deb installs.
    for (const [, source] of config.matchAll(/- (resources\/\S+?)=/g)) {
      expect(existsSync(resolve(import.meta.dirname, '../..', source!)), source).toBe(true)
    }
  })

  it('declares the license and the metadata the installers show', () => {
    const read = (file: string): string =>
      readFileSync(resolve(import.meta.dirname, '../..', file), 'utf8')
    expect(pkg.license).toBe('MIT')
    // Becomes the .deb maintainer and the Windows publisher.
    expect(pkg.author.name).toBeTruthy()
    expect(pkg.author.email).toContain('@')
    expect(pkg.homepage).toMatch(/^https:/)
    expect(read('LICENSE')).toContain('MIT License')
    expect(read('electron-builder.yml')).toContain('license: LICENSE')
    expect(read('resources/linux/dev.inkfold.app.metainfo.xml')).toContain(
      '<project_license>MIT</project_license>',
    )
  })
})
