// electron-builder `beforePack` hook: writes into `.packaging/` the files that are generated for
// the installers (see electron-builder.yml).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectPackages, renderMetainfo, thirdPartyNotices } from './packaging-lib.mjs'

export default function beforePack() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const out = join(root, '.packaging')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'THIRD_PARTY_LICENSES.txt'), thirdPartyNotices(collectPackages(root)))
  writeFileSync(
    join(out, 'dev.inkfold.app.metainfo.xml'),
    renderMetainfo(
      read('resources/linux/dev.inkfold.app.metainfo.xml'),
      read('CHANGELOG.md'),
      JSON.parse(read('package.json')).homepage,
    ),
  )
}
