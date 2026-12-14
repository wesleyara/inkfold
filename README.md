<p align="center">
  <img src="resources/icon.svg" alt="Inkfold" width="96" height="96" />
</p>

<h1 align="center">Inkfold</h1>

<p align="center">
  Annotate PDFs and build notebooks with your pen tablet.
</p>

<p align="center">
  <a href="https://github.com/wesleyara/inkfold/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/wesleyara/inkfold/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://github.com/wesleyara/inkfold/releases"><img alt="Release" src="https://img.shields.io/github/v/release/wesleyara/inkfold?include_prereleases" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg" /></a>
</p>

<!-- TODO: add a screenshot or GIF of the editor. -->

Inkfold is an open source desktop app (Electron + Vue) for people who study or work with PDFs and
write with a pen tablet. Build a notebook from pages of several PDFs, add blank pages for scratch
work, write on top with pressure-sensitive ink, and export the result as a regular PDF.

## Features

- Notebooks that mix pages from several PDFs and blank pages (plain, lined, grid, dotted,
  millimeter)
- Pressure-sensitive pen, translucent highlighter and two kinds of eraser, with unlimited undo and
  redo
- Lasso to move, resize, recolor, copy and delete ink
- Continuous or single-page view, zoom, pan and a thumbnail panel
- Reorder, duplicate, delete and rotate pages at any time
- A self-contained `.inkfold` notebook file with autosave
- Export to PDF with vector strokes
- Configurable pen buttons, mouse and touch
- Light and dark themes
- Seven languages: English, Português (Brasil), Español, Italiano, Français, Deutsch, 简体中文

### Known limitation

Pages from a PDF that is protected against changes (encrypted with an owner password) can be
imported and annotated, but **an export that includes them fails**; export a range without them, if
there are other pages. PDFs that need a password to open cannot be imported.

## Download

Installers (AppImage and `.deb` for Linux, `.exe` for Windows) are on the
[Releases](https://github.com/wesleyara/inkfold/releases) page.

The Windows installer is not code signed yet, so SmartScreen may show "Windows protected your PC".
If you downloaded it from the page above, choose **More info > Run anyway**.

## Using a pen tablet

Inkfold reads the browser Pointer Events API, so any tablet your operating system exposes as a
pointer device works, including tablets without a screen (Wacom, XP-Pen, Huion and similar).
Pen pressure, tilt, the side buttons and the eraser tip are available to the app. On Linux, make
sure the tablet driver (`libwacom`, `xf86-input-wacom`, OpenTabletDriver or the vendor driver) is
installed and the device is recognised by the system.

In **Preferences > Pens**, tell Inkfold what your pen has (0 to 3 side buttons, with or without an
eraser end) or let **Detect my pen** find out, then give each button an action: move the page, erase,
zoom, pen or highlighter while held, switch between pen and eraser, undo or redo. If a button is not
detected, the tablet driver has probably remapped it (for example to a keyboard key); change it in
the driver's settings.

## Build from source

Requirements: Node.js 24 or newer (see [`.nvmrc`](.nvmrc)) and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/wesleyara/inkfold.git
cd inkfold
pnpm install
pnpm dev
```

Other scripts: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e`. See
[docs/development.md](docs/development.md) for details.

## Stack

Electron, Vue 3 with TypeScript and Vite (electron-vite), Pinia, reka-ui, vue-i18n, pdf.js,
pdf-lib and perfect-freehand. Tests use Vitest and Playwright.

## Roadmap

- **F0 Foundation:** scaffold, design system, i18n, quality tooling, tests, CI and release
- **F1 MVP:** notebook file, import pages from PDFs, blank pages, viewer, ink, preferences, export
  (done)
- **F2:** lasso selection (done), shapes and text, cropping regions, Markdown blocks, export of
  protected PDFs
- **F3:** page tags, per-page timer, text search, side-by-side panes, PNG export

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) first. For security issues, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
