# Releases

Versions follow [Semantic Versioning](https://semver.org). Release notes follow
[Keep a Changelog](https://keepachangelog.com) in `CHANGELOG.md`.

## Flow

1. Features and fixes are merged into `develop` through pull requests.
2. A maintainer cuts the release **from `develop`** with a clean working tree and `HEAD` equal to
   `origin/develop`. The release script bumps the version, rolls the `## [Unreleased]` section of
   the changelog into the new version, creates the `chore(release): vX.Y.Z` commit and an annotated
   tag, and pushes them.
3. A pull request from `develop` to `main` is merged.
4. The merge to `main` triggers the release workflow, which builds installers on a matrix of
   operating systems and publishes a GitHub Release with the notes and the installers attached.

## Installers

- Linux: AppImage and `.deb`
- Windows: NSIS `.exe`

The installers register the `.inkfold` file type.

### What goes into the package

electron-builder copies `out/` plus the production `dependencies` and their `node_modules`.
The renderer is fully bundled by Vite, so libraries used only there do not need to ship as
`node_modules`. Keep in `dependencies` only what the main process imports at runtime (it
externalizes them, e.g. `fflate`).

`pdfjs-dist` is a `devDependency` for this reason: it runs only in the sandboxed renderer, where
pdf.js never takes its Node.js path and never loads its optional native canvas
(`@napi-rs/canvas`). As a `dependency` it made electron-builder warn that the platform binaries
of `@napi-rs/canvas` were not bundled, for a module the app never loads.

To check an installer's app before a release, run the e2e suite against it:

```bash
pnpm dist:linux
E2E_BUILT=1 E2E_PACKAGED=dist/linux-unpacked/inkfold pnpm test:e2e
```

## Commands

```bash
pnpm release:patch   # or release:minor / release:major; add --dry-run to preview
pnpm dist:linux      # local AppImage and .deb in dist/
pnpm dist:win        # NSIS installer (on Windows)
```
