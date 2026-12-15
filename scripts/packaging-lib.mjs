// Pure helpers of `before-pack.mjs`: third-party license notices and AppStream releases.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { changelogNotes } from './release-lib.mjs'

/**
 * Libraries Vite bundles into the app although they are not in `dependencies` (see
 * docs/release.md). Their own dependencies are not bundled, so they are not followed.
 */
export const BUNDLED_DEV_DEPENDENCIES = ['pdfjs-dist']

const LICENSE_FILE = /^(licen[sc]e|copying|notice)([.-].*)?$/i

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

/** Where Node would resolve `name` from `from`, or null. pnpm links are followed. */
function findPackage(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dirname(dir) === dir) return null
  }
}

/** The license a text is, for packages whose package.json names none (khroma, for one). */
function licenseFromText(text) {
  return /Permission is hereby granted, free of charge/.test(text) ? 'MIT' : 'UNKNOWN'
}

function describe(dir) {
  const pkg = readJson(join(dir, 'package.json'))
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  const texts = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((file) => readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim())
  const text = texts.join('\n\n')
  return {
    name: pkg.name,
    version: pkg.version,
    license: pkg.license ?? licenseFromText(text),
    author: author ?? '',
    text,
  }
}

/** Every package whose code ends up in the app, sorted by name and version. */
export function collectPackages(projectDir) {
  const root = realpathSync(projectDir)
  const seen = new Map()
  const visit = (name, from, follow) => {
    const dir = findPackage(name, from)
    if (!dir) throw new Error(`Cannot find the package "${name}" needed by ${from}`)
    if (seen.has(dir)) return
    seen.set(dir, describe(dir))
    if (!follow) return
    const { dependencies = {} } = readJson(join(dir, 'package.json'))
    for (const dependency of Object.keys(dependencies)) visit(dependency, dir, true)
  }
  const { dependencies = {} } = readJson(join(root, 'package.json'))
  for (const name of Object.keys(dependencies)) visit(name, root, true)
  for (const name of BUNDLED_DEV_DEPENDENCIES) visit(name, root, false)
  return [...seen.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'),
  )
}

/** The THIRD_PARTY_LICENSES.txt file. A package without a license file is named with its author. */
export function thirdPartyNotices(packages) {
  const rule = '-'.repeat(80)
  const sections = packages.map(({ name, version, license, author, text }) => {
    const notice =
      text || `No license file in the package. License: ${license}.${author ? ` ${author}` : ''}`
    return `${rule}\n${name} ${version} (${license})\n${rule}\n\n${notice}\n`
  })
  const intro =
    'Inkfold includes the software and fonts below, each under its own license.\n' +
    'Electron and Chromium are listed in LICENSE.electron.txt and LICENSES.chromium.html.\n'
  return `${intro}\n${sections.join('\n')}`
}

/** Markdown inline marks dropped and XML characters escaped. */
const plainText = (markdown) =>
  markdown
    .replace(/`|\*\*/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

/**
 * The AppStream `<description>` of the notes of one version: each `### Title` is a paragraph and
 * its bullets a list. Wrapped lines are joined. Returns an empty string when there are no notes.
 */
function releaseDescription(notes) {
  const blocks = []
  let items = null
  for (const line of (notes ?? '').split('\n')) {
    const title = /^### (.+)$/.exec(line)
    const bullet = /^- (.+)$/.exec(line)
    if (title) {
      blocks.push({ title: title[1] })
      items = null
    } else if (bullet) {
      if (!items) blocks.push({ items: (items = []) })
      items.push(bullet[1])
    } else if (line.trim() && items) {
      items[items.length - 1] += ` ${line.trim()}`
    }
  }
  if (!blocks.length) return ''
  const xml = blocks.map((block) =>
    block.title
      ? `        <p>${plainText(block.title)}</p>`
      : `        <ul>\n${block.items.map((item) => `          <li>${plainText(item)}</li>`).join('\n')}\n        </ul>`,
  )
  return `      <description>\n${xml.join('\n')}\n      </description>\n`
}

/** Fills the `<!-- releases -->` mark with the released versions of the changelog and their notes. */
export function renderMetainfo(template, changelog, repositoryUrl) {
  const releases = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})/gm)].map(
    ([, version, date]) =>
      `<release version="${version}" date="${date}">\n` +
      releaseDescription(changelogNotes(changelog, version)) +
      `      <url type="details">${repositoryUrl}/releases/tag/v${version}</url>\n` +
      `    </release>`,
  )
  if (!releases.length) throw new Error('No released version in CHANGELOG.md')
  if (!template.includes('<!-- releases -->')) throw new Error('No releases mark in the metainfo')
  return template.replace('<!-- releases -->', () => releases.join('\n    '))
}
