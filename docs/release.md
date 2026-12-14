# Releases

Versions follow [Semantic Versioning](https://semver.org). Release notes follow
[Keep a Changelog](https://keepachangelog.com) in `CHANGELOG.md`.

## Flow

1. Features and fixes are merged into `develop` through pull requests.
2. A maintainer cuts the release **from `develop`** with a clean working tree and `HEAD` equal to
   `origin/develop`. The release script bumps the version, rolls the `## [Unreleased]` section of
   the changelog into the new version, creates the `chore(release): vX.Y.Z` commit and an annotated
   tag, and pushes them. Commit subjects make the notes only when `## [Unreleased]` is empty;
   otherwise they are ignored, so write every user-facing change there.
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

`linux-unpacked` is what goes into both Linux installers. To test the AppImage's own contents,
extract it and point `E2E_PACKAGED` at the binary inside:

```bash
(cd /tmp && "$OLDPWD"/dist/Inkfold-*-linux-x86_64.AppImage --appimage-extract)
E2E_BUILT=1 E2E_PACKAGED=/tmp/squashfs-root/inkfold pnpm test:e2e
```

The Windows installer is built by the release workflow but not tested by CI yet: open it by hand
before a release (or run `pnpm dist:win` and `E2E_PACKAGED` on Windows).

## Licenses and metadata

| What                                                                 | Where it comes from                                                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `.deb` control (maintainer, homepage, license, section, description) | `package.json` (`author`, `homepage`, `license`) and `electron-builder.yml`         |
| `.desktop` entry (`Categories`, `Comment`, `Keywords`)               | `linux` in `electron-builder.yml`                                                   |
| `/usr/share/doc/inkfold/copyright`                                   | `resources/linux/copyright`                                                         |
| Software center page (AppStream)                                     | `resources/linux/dev.inkfold.app.metainfo.xml`; releases filled from `CHANGELOG.md` |
| Windows publisher and copyright                                      | `author.name` and `copyright`                                                       |
| Windows installer license page                                       | `nsis.license`, the repository `LICENSE`                                            |

Every package ships, next to the executable, `LICENSE` (Inkfold, MIT), `THIRD_PARTY_LICENSES.txt`,
`LICENSE.electron.txt` and `LICENSES.chromium.html`. `scripts/before-pack.mjs` (electron-builder's
`beforePack`) generates the third-party file and the AppStream metadata into `.packaging/`. It
lists the `dependencies` and their dependencies, plus `BUNDLED_DEV_DEPENDENCIES` in
`scripts/packaging-lib.mjs`: **add there any `devDependency` whose code Vite bundles into the app**.

To check a Linux package before a release:

```bash
pnpm dist:linux
dpkg-deb -I dist/*.deb
lintian dist/*.deb
dpkg-deb -R dist/*.deb /tmp/inkfold-deb && appstreamcli validate-tree --pedantic /tmp/inkfold-deb
```

Only the license and metadata tags matter here. These are expected and left as they are:

- inherent to an Electron app: `dir-or-file-in-opt`, `embedded-library`, `unstripped-binary-or-object`,
  `shared-library-is-executable`
- from the tools that build the package: `unknown-field` (`License`, `Vendor`),
  `syntax-error-in-debian-changelog`, the maintainer script warnings
- from your umask in a local build: `non-standard-file-perm`, `non-standard-dir-perm`; the release is
  built on CI

The AppStream page has no screenshots yet.

A software center that opens a `.deb` file **before it is installed** reads it through PackageKit,
whose apt backend always reports the license as unknown and reads neither the AppStream file nor its
releases and age rating. Check the app page after installing the package. A removed but not purged
older install of the same version also hides the new description (`sudo apt purge inkfold`).

## Code signing (Windows)

**Decision: the Windows installer is not signed for now.** Windows SmartScreen shows "Windows
protected your PC" with an unknown publisher; the user picks **More info > Run anyway**. The
publisher name in the installed apps list comes from `package.json` and is not verified.

Options looked at in December 2026 (check current terms before choosing):

| Option                                                                                                              | Cost                   | Notes                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [SignPath Foundation](https://signpath.org/terms.html)                                                              | free for open source   | Preferred next step. Needs an application and approval, MFA and a public code signing policy; the publisher shown is SignPath Foundation |
| [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) (was Trusted Signing) | about US$ 10/month     | Individuals only in the US and Canada; organizations in more countries                                                                   |
| Certificate from a certificate authority (OV or EV)                                                                 | a few hundred US$/year | Key must live in a hardware token or cloud HSM                                                                                           |

None of them removes the SmartScreen prompt at once: reputation builds with downloads, and EV
certificates no longer skip it.

## Commands

```bash
pnpm release:patch   # or release:minor / release:major; add --dry-run to preview
pnpm dist:linux      # local AppImage and .deb in dist/
pnpm dist:win        # NSIS installer (on Windows)
```
