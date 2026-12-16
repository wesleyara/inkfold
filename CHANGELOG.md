# Changelog

All notable changes to Inkfold. The project follows [semantic versioning](https://semver.org).

## [Unreleased]

### Added

- search the text of the imported PDFs (Ctrl+F): matches are highlighted and you step through them;
  accents and case are ignored. Scanned pages without a text layer find nothing
- links of imported PDFs work in the viewer: tap one with the hand tool, or Ctrl+click it with any
  tool; web and mail addresses ask before opening
- outline of the imported PDFs in the left panel: jump to a chapter or section, also after
  reordering pages
- page layers: add, rename, reorder, hide, lock and delete them in a side panel (Ctrl+PageUp /
  Ctrl+PageDown switch); drawing, erasing and selecting act on the active one, and hidden layers are
  left out of thumbnails and the exported PDF. Notebooks saved by this version cannot be opened by
  earlier ones
- crop a region of a PDF page (C) and paste it on any page as vectors, sharp at any zoom and in the
  exported PDF; move, resize and delete it with the lasso
- pictures on the page (PNG, JPEG, WebP, SVG): insert from a file, paste from the clipboard or drop
  them on the notebook; move, resize, rotate, copy and delete them like other objects; they are
  stored once in the `.inkfold` file and drawn in the exported PDF

### Fixed

- links between pages of an imported PDF are no longer lost when the notebook is saved
- the recent notebooks image no longer goes missing for scanned or image-heavy first pages (it falls
  back to JPEG when the PNG is too big to keep)

## [1.0.0] - 2026-12-14

### Added

- add the `.inkfold` notebook format: new, open, save, save as and autosave, keeping only the PDF
  pages the notebook uses
- add the recent notebooks start screen with first-page thumbnails and a menu (right click, "⋯" or
  Shift+F10): open, show in folder, rename, duplicate, copy path, remove from the list and move to
  the trash
- import pages picked from one or more PDFs
- add blank pages: plain, lined, grid, dotted and millimeter, with a default template of your choice
- view pages in continuous scroll or one at a time, with zoom, pan and a thumbnail panel
- reorder, duplicate, delete and rotate pages
- draw with a pressure sensitive pen and a highlighter, and erase whole strokes or areas (Shift+E)
- select ink with a freeform or rectangle lasso (L, Shift+L) to move, resize, recolor or delete it,
  and copy, cut and paste it across pages
- undo and redo without limit
- export the notebook as a PDF: all pages or a range, with or without annotations, keeping the ink
  as vectors and the links between exported pages, with progress and cancel
- add preferences: theme, inverted pages in the dark theme, language, mouse and touch, and the list
  of keyboard shortcuts
- add a Pens tab to the preferences: up to three side buttons and the eraser end, each with its own
  action (move, erase, zoom, pen or highlighter while held, switch to the eraser, undo, redo), a
  place to test the pen and automatic detection of its buttons
- open `.inkfold` files from the system (double click), and register their file type and document
  icon (`.deb` and Windows)
- keep or ask about unsaved changes when closing the window, quitting or switching notebooks
- declare the license, maintainer and app details in the installers: license page on Windows,
  software center information on Linux, and the third-party licenses in every package

### Fixed

- show the app icon in the AppImage and `.deb` installs
- load the interface fonts blocked by the Content Security Policy
- stop packaging an unused native canvas in the installers

## [0.1.1] - 2026-12-12

### Added

- add Inkfold brand: logo mark, app icon and favicon
- add i18n with 7 locales and persisted language choice
- add design system tokens, fonts and base components
- scaffold Electron + Vue + Vite + TypeScript app

### Fixed

- **release:** merge changelog sections with the same title
- put the clicklocal MCP server path on one line

### Changed

- rename every pdf-board reference to Inkfold
