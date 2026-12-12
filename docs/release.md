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

## Commands

```bash
pnpm release:patch   # or release:minor / release:major; add --dry-run to preview
pnpm dist:linux      # local AppImage and .deb in dist/
pnpm dist:win        # NSIS installer (on Windows)
```
