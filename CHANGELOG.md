# Changelog

All notable changes to Inkfold. The project follows [semantic versioning](https://semver.org).

## [Unreleased]

### Added

- declare the license, maintainer and app details in the installers: license page on Windows,
  software center information on Linux, and the third-party licenses in every package
- add the `.inkfold` notebook format: new, open, save, save as and autosave
- add the recent notebooks start screen with first-page thumbnails
- add a menu to recent notebooks (right click, "⋯" or Shift+F10): open, show in folder, rename,
  duplicate, copy path, remove from the list and move to the trash
- draw on pages with a pressure sensitive pen and a highlighter, erase whole strokes or areas, and
  undo or redo without limit
- export the notebook as a PDF: all pages or a range, with or without annotations, keeping the ink
  as vectors, with progress and cancel
- add preferences: theme, inverted pages in the dark theme, language, what the pen, its side button
  and eraser end, the mouse and touch do, and the list of keyboard shortcuts
- store only the PDF pages a notebook uses in its file, leaving out PDFs with no page left
- open `.inkfold` files from the system (double click), and register their file type and document
  icon (`.deb` and Windows)
- pick between the standard and the stroke eraser on the toolbar (Shift+E), with the eraser size at
  hand; the standard one is now the default
- add a Pens tab to the preferences: up to three side buttons and the eraser end, each with its own
  action (move, erase, zoom, pen or highlighter while held, switch to the eraser, undo, redo), a
  place to test the pen and automatic detection of its buttons
- choose the default blank page template, and pick a template from the "+" between thumbnails and
  from their context menu
- add blank pages as plain white paper by default, instead of repeating the last options of the
  dialog
- make exported PDFs much smaller with no visible change, and stop links from bringing pages that
  were not exported into the file
- select ink with a freeform or rectangle lasso (L, Shift+L) to move, resize, recolor or delete it,
  and copy, cut and paste it across pages, all undoable

### Fixed

- keep links between pages working in the exported PDF
- leave out of the exported PDF the images of pages that were not exported, when the source
  shares them between pages
- stop the tooltip from staying on a button when a dialog or menu closes and gives it the focus back
- group the notebook header actions, with "Save as" in a menu next to "Save"
- load the inlined UI fonts blocked by the Content Security Policy
- stop packaging pdf.js and its unused native canvas in the installers
- save pending changes, or ask about unsaved ones, when closing the window or quitting
- keep unsaved changes when creating, opening or closing a notebook, and block reloads that would
  drop them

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
