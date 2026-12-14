import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectPackages, renderMetainfo, thirdPartyNotices } from '../../scripts/packaging-lib.mjs'

const root = resolve(import.meta.dirname, '../..')

describe('third-party notices', () => {
  const packages = collectPackages(root)
  const names = packages.map((p) => p.name)

  it('lists what the app ships, including what Vite bundles', () => {
    for (const name of ['vue', 'pdf-lib', 'pako', 'pdfjs-dist', '@fontsource/archivo']) {
      expect(names).toContain(name)
    }
    expect(names).not.toContain('electron-builder')
    expect(names).not.toContain('@napi-rs/canvas')
  })

  it('has a license for every package', () => {
    expect(packages.filter((p) => p.license === 'UNKNOWN').map((p) => p.name)).toEqual([])
  })

  it('writes the license text, or the license and author when there is no file', () => {
    const base = { version: '1.0.0', license: 'MIT', author: 'Ann' }
    const notices = thirdPartyNotices([
      { ...base, name: 'with-file', text: 'The full text' },
      { ...base, name: 'without-file', text: '' },
    ])
    expect(notices).toContain('with-file 1.0.0 (MIT)')
    expect(notices).toContain('The full text')
    expect(notices).toContain('No license file in the package. License: MIT. Ann')
  })
})

describe('AppStream releases', () => {
  const url = 'https://example.test/app'

  it('lists the released versions of the changelog', () => {
    const changelog =
      '## [Unreleased]\n\n## [1.1.0] - 2026-02-01\n\n- x\n\n## [1.0.0] - 2026-01-01\n'
    const xml = renderMetainfo('<releases><!-- releases --></releases>', changelog, url)
    expect(xml).toContain('<release version="1.1.0" date="2026-02-01">')
    expect(xml).toContain(`${url}/releases/tag/v1.0.0`)
    expect(xml).not.toContain('Unreleased')
  })

  it('describes each release with its notes, joining wrapped lines', () => {
    const changelog =
      '## [1.0.0] - 2026-01-01\n\n### Added\n\n- pens & `tools`\n  on a second <line>\n- **release:** x\n'
    const xml = renderMetainfo('<!-- releases -->', changelog, url)
    expect(xml).toContain('<p>Added</p>')
    expect(xml).toContain('<li>pens &amp; tools on a second &lt;line&gt;</li>')
    expect(xml).toContain('<li>release: x</li>')
  })

  it('refuses a changelog without releases', () => {
    expect(() => renderMetainfo('<!-- releases -->', '## [Unreleased]\n', url)).toThrow()
  })

  it('fills the checked-in template', () => {
    const read = (file: string): string => readFileSync(resolve(root, file), 'utf8')
    const xml = renderMetainfo(
      read('resources/linux/dev.inkfold.app.metainfo.xml'),
      read('CHANGELOG.md'),
      url,
    )
    expect(xml).toContain('<release version="')
    // An empty rating element shows as "no information" in GNOME Software.
    expect(xml).toContain('<content_attribute id="violence-cartoon">none</content_attribute>')
  })
})
