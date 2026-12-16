# Inkfold (pdf-board)

Open-source desktop app (Electron + Vue 3) to annotate PDFs and build notebooks with a pen tablet.
Notebooks are saved as `.inkfold` files. Deeper docs live in [`docs/`](docs/); this file is the
quick map. **Update the matching section of this file whenever a card changes behavior.**

## Language

Everything in the repository (code, comments, docs, commits, PRs, UI source strings) is in
**English**. Other languages live only in `src/renderer/src/locales/*.json`.

## Stack

Electron 45, Vue 3 (Composition API, `<script setup lang="ts">`), TypeScript, Pinia, vue-i18n,
reka-ui (headless primitives), lucide-vue-next (icons), pdfjs-dist (render), pdf-lib (export),
perfect-freehand (ink), md-editor-v3 + KaTeX + mermaid + highlight.js (Markdown blocks), mathjax-full (formula vectors), electron-vite, Vitest, Playwright (`_electron`), pnpm, Node >= 24.

## Layout

```
electron/main/       main process (window, IPC handlers, settings.json in userData)
electron/preload/    sandboxed bridge, exposes window.api
src/renderer/src/    Vue app: components/, components/ui/, composables/, stores/, lib/,
                     styles/, locales/, i18n/, dev/ (catalog)
src/shared/          types and helpers used by all processes (ipc.ts, locales.ts)
tests/e2e/           Playwright specs; tests/unit/ and tests/fixtures/ (generated PDFs)
scripts/             release and fixture scripts
resources/           app icons
docs/                architecture, development, file-format, i18n, release
```

Aliases: `@` = `src/renderer/src`, `@shared` = `src/shared`.

## Scripts

`pnpm dev` (hot reload) · `pnpm build` (typecheck + bundle) · `pnpm lint` · `pnpm format` ·
`pnpm typecheck` · `pnpm test` / `test:watch` (Vitest) · `pnpm test:e2e` (builds, then Playwright;
`E2E_BUILT=1` reuses `out/`; on Linux under `xvfb-run`, `E2E_HEADED=1` to watch) · `pnpm fixtures` · `pnpm dist[:linux|:win]` ·
`pnpm release:patch|minor|major`. Before a PR run lint, typecheck, test and test:e2e.

## Architecture rules

- Renderer has no Node access. Anything system-level goes through IPC: add the channel to
  `IpcInvokeMap` and `IPC_CHANNELS` in `src/shared/ipc.ts` (main -> renderer events go in
  `IpcEventMap`), handle it in `electron/main/ipc.ts`,
  expose it in the preload and `InkfoldApi`. See [docs/architecture.md](docs/architecture.md).
- Window: `contextIsolation`, `sandbox`, no `nodeIntegration`. Never loosen these.
- Page rendering is layered: PDF bitmap, committed ink (vectors), active stroke canvas, objects.

## Design system

- Tokens: `src/renderer/src/styles/tokens.css` (light in `:root`, dark in `.dark`). Use the
  **semantic** tokens (`--color-*`, `--space-*`, `--text-*`, `--radius`, `--control-*`), never the
  raw scales (`--gray-*`, `--cobalt-*`). `tokens.test.ts` enforces WCAG AA; keep it green.
- Fonts: Archivo (display), IBM Plex Sans (UI), JetBrains Mono (mono), via `@fontsource`.
- Base components in `components/ui/` (exported from `ui/index.ts`); browse them at `#/catalog`
  under `pnpm dev`. Use them instead of raw elements. See the `ui-component` skill.
- Tooltips open on hover or keyboard navigation only, not when focus is given back to a button.

## i18n

Seven locales: en (source and fallback), pt-BR, es, it, fr, de, zh-CN. Never hard-code UI text;
use `t('area.key')`. A unit test fails on missing/extra keys or lost placeholders. See the
`i18n-keys` skill and [docs/i18n.md](docs/i18n.md).

## `.inkfold` format

A ZIP with a first `mimetype` entry, `board.json` (`schemaVersion`, sources, pages, objects, tags, preferences),
`sources/<hash>.pdf` and `assets/<hash>` (pictures of `image` objects, only the ones in use). Each save writes only the source pages in use
(`electron/main/compact-sources.ts`); memory keeps the whole PDFs for undo. Saves are atomic (temp file + rename); older versions are migrated on open.
Draft spec: [docs/file-format.md](docs/file-format.md). Update it with any format change.

- **Page layers (F4):** `page.layers` (`{id, name?, hidden?, locked?}`, bottom to top) and
  `object.layer`, both absent while a page only has the default `layer-1` (schema 2; the parser is
  lenient and never fails on a bad layer). Pure `src/shared/page-layers.ts` (`shownObjects` filters
  hidden layers and orders by layer; screen, recent image and export all use it). Layers order
  objects within a kind, not across kinds. Not the same thing as `layers.ts` (z-order of objects).
  The active layer is notebook store state (`activeLayer`, `writableLayer`), neither saved nor
  undone. **The store is the one place that assigns layers:** `addStroke` / `addStrokes` put new
  objects on the active layer and refuse a hidden or locked one; `editStrokes` keeps the replaced
  object's layer. `InkLayer.vue` gets all shown objects and filters only what it can hit
  (`editable`), so eraser previews keep the other layers; the selection store does the same.
  `LayersPanel.vue` (header button, state in `stores/viewer.ts`) and Mod+PageUp / Mod+PageDown go
  through `composables/useLayerCommands.ts`, which commits drafts first. Export has "Include hidden
  layers". New object kinds must be created through the store.

## Git, commits, releases

Branch `feat/<slug>` or `fix/<slug>` from `develop`; PR back to `develop` with a merge commit;
Conventional Commits, header <= 72 chars (husky + commitlint + lint-staged enforce it). Releases
are cut from `develop`, then `develop` -> `main`. See the `git-workflow` skill and
[docs/release.md](docs/release.md). Do not add co-author or "generated by" lines to commits or PRs.

## Tests

Every feature ships Vitest unit tests (next to the code) and, if it has a UI flow, a Playwright
e2e spec. See the `testing` skill.

## Skills

| Skill             | Use when                                                     |
| ----------------- | ------------------------------------------------------------ |
| `clicklocal-task` | Working on a numbered card of the ClickLocal board "PDF mcp" |
| `git-workflow`    | Branching, committing, opening PRs, cutting releases         |
| `ui-component`    | Creating or changing Vue components and styles               |
| `i18n-keys`       | Adding or changing any user-visible text                     |
| `testing`         | Writing unit or e2e tests, fixtures                          |

## Features

<!-- One short section per feature, added or updated by each card. -->

- **Foundation (F0):** scaffold, design system and catalog, i18n (7 locales, chosen in the preferences),
  quality hooks, test base, CI and release pipeline, Claude context (this file and skills).
- **Installer metadata (F0):** license, maintainer, AppStream (`resources/linux/*.metainfo.xml`),
  Debian `copyright` and third-party notices. `scripts/before-pack.mjs` writes the generated files to
  `.packaging/`; a `devDependency` that Vite bundles must be in `BUNDLED_DEV_DEPENDENCIES`
  (`scripts/packaging-lib.mjs`). Windows is unsigned; see [docs/release.md](docs/release.md).
- **`.inkfold` files (F1):** schema v1 + migrations in `src/shared/notebook.ts`; zip read/write,
  atomic save and open-notebook sessions in `electron/main/` (`notebook-*.ts`, `atomic-write.ts`,
  `recents.ts`); `stores/notebook.ts` (save state, 1.5 s autosave once a file exists);
  start screen with recent notebooks (thumbnail via pdf.js in `lib/thumbnail.ts`); notebook screen
  shell (`NotebookPage.vue`). Shortcuts Mod+N/O/S/Shift+S in `App.vue`. E2E tests stub native
  dialogs with `app.evaluate`.
- **Recent notebook menu (F1):** `RecentNotebookCard.vue` opens one list of entries
  (`RecentMenuItems.vue`) on right click, on the "⋯" button and on Shift+F10 / the menu key; rename
  and trash confirm in dialogs hosted by `HomePage.vue`. `electron/main/recent-actions.ts` acts
  only on files in the recent list; `notebook-files.ts` renames and duplicates with a hard link (or
  exclusive copy), so no file is ever replaced; trash is `shell.trashItem`, never a delete. Open
  sessions follow a rename (`notebooks.relocate`). Name rules in `src/shared/notebook-name.ts`; a
  missing file only offers "Copy path" and "Remove from list".
  The list's image is a PNG, or a JPEG when the PNG passes `MAX_THUMBNAIL_LENGTH` (`src/shared/recent-thumbnail.ts`); `recents.ts` drops bigger ones, which used to leave scanned PDFs with no image.
- **Opening from the system (F1):** single instance; `electron/main/open-request.ts` reads the file
  from the command line (first start and second ones) and `composables/useOpenRequests.ts` opens it,
  keeping unsaved changes. The archive starts with an uncompressed `mimetype` entry
  (`application/x-inkfold`); `resources/linux/inkfold-mime.xml` (magic rule, document icon) is
  installed by `deb.fpm`, not generated from `fileAssociations`. See
  [docs/architecture.md](docs/architecture.md#opening-files-from-the-system).
- **Import PDF pages (F1):** `ImportPdfDialog.vue` (+ `PdfPageThumb.vue`): pick 1+ PDFs (button or
  drag and drop on `NotebookPage.vue`), choose pages by thumbnail click / shift-click or a range
  like `3, 7-9` (`src/shared/page-range.ts`), insert at the end or before/after the current page.
  `lib/pdf.ts` wraps pdf.js (password / invalid errors); `lib/import-pages.ts` adds sources (dedup
  by hash) and pages; `notebookStore.importPdfPages` calls IPC `notebook:add-source`, which copies
  the bytes into the main-process session (the file later gets only the used pages). IPC `dialog:open-pdfs` shows the multi-select picker.
- **Blank pages (F1):** five vector templates (plain, lined, grid, dotted, millimeter) generated by
  `buildPattern` in `src/shared/page-template.ts`; drawn on canvas by `lib/page-template-canvas.ts`
  (also used by thumbnails and the dialog previews) and into PDFs by `page-template-pdf.ts` (used by
  the export). `BlankPage` has optional `background` and `spacing`. `lib/blank-pages.ts` adds the page
  (size inherited from the neighbor page, else A4; or A4/Letter). Quick adds (`addBlankPageQuick`:
  menu entries and Mod+Shift+N) use white paper, default spacing and the neighbor's size, with the
  app preference `blankTemplate` (default `plain`) unless a template was picked. Only the dialog
  ("More options…", with "use as default") writes and reads `board.preferences.blankPage`.
  `BlankPageMenuItems.vue` is the one list of entries, used by the header menu
  (`NotebookPage.vue`), the "+" between thumbnails and the thumbnail context submenu
  (`ContextMenuSub` in `components/ui/`); the last two insert after that thumbnail, also via the
  dialog (`AddBlankPageDialog.vue`, `at` prop).
- **Viewer (F1):** `PageViewer.vue` (continuous scroll or single page, zoom, pan) and
  `ThumbnailStrip.vue` (collapsible, current page, "+" to insert). Both are virtualized with the pure
  geometry in `lib/viewer-layout.ts` (layout, visible range, current page, fit zoom, zoom anchor that
  keeps the point under the cursor). `composables/useViewerContext.ts` (provided by
  `NotebookPage.vue`) shares one `lib/page-renderer.ts` (pdf.js docs per source, page sizes,
  `lib/bitmap-cache.ts` LRU bounded by pixels) and per-page strokes. `PageCanvas.vue` draws bitmap +
  committed ink. Each viewer page also holds the PDF's link layer (see PDF links) and the drawing surface (see Ink). Mode, zoom and panel state live in
  `stores/viewer.ts` (localStorage, not the notebook). Shortcuts: Mod+= / Mod+- / Mod+0 (fit width),
  Ctrl+wheel or pinch to zoom (`wheelZoomFactor`: a trackpad pinch arrives as Ctrl+wheel with
  fractional deltas and follows Chromium's `exp(-Σdelta/100)`; mouse notches zoom gently), Space+drag or middle button to pan, Home/End, PageUp/PageDown in single
  page mode. `currentPageIndex` in the notebook store follows the scroll and drives it.
- **Ink (F1):** pure `src/shared/ink.ts` (perfect-freehand outline, highlighter blend, both erasers;
  also used by the export). `InkLayer.vue` is the per-page drawing surface: Pointer Events with coalesced
  points (predicted ones are not drawn: they left loose tails when the pen turned), its own canvas for
  the live stroke; which inputs draw or erase comes from the preferences (see below), and pans,
  the middle mouse button and Space+drag stay with the viewer. Pressure comes from any
  non-touch pointer (a mouse reports 0.5), unless turned off. `InkToolbar.vue` (floating, top) and `stores/ink.ts` (tool, colors, widths, eraser
  type and size, pressure toggle; localStorage, not the notebook). There are two erasers, picked on
  the eraser button itself (click it again, hold it or use the side button: `ToolVariantItem.vue`
  in `components/ui/`): the standard one (`area`, default) removes what passes under the circle, the
  stroke one (`stroke`) whole strokes; with either active the toolbar shows the size presets.
  Shortcuts P / H / E, Shift+E switches the eraser type; "Pan" (hand)
  drags instead of drawing. Committed ink is drawn by `PageCanvas.vue` (highlighter canvas under the
  pen, CSS blend) and `drawInk` for thumbnails. Stroke objects are immutable and `markRaw`ed, so the
  store's deep watcher never walks their points; `addStroke` / `eraseStrokes` are the edits.
- **Page operations and undo (F1):** pure `lib/page-operations.ts` (move, move by one, duplicate with
  objects, delete with objects, rotate; pages are replaced, never mutated). The notebook store's
  `record(label, mutate)` wraps every board edit in `lib/history.ts` (snapshots of the raw page,
  object and source lists plus current page and selection; no-op edits are not recorded; cleared on
  load). Imports, blank pages and erasing are recorded too; new edit kinds should go through `record`
  (a drawn stroke pushes its own small entry). Undo is unlimited for the session.
  `selection` holds the selected page ids; `targetPageIds()` is the selection when it includes the
  current page, else the current page. `ThumbnailStrip.vue`: click / Ctrl+click / Shift+click to
  select, pointer drag to reorder (mouse and pen, with drop indicator and edge scroll), context menu,
  Alt+Up/Down, Delete, Mod+A. Global in `App.vue` (not in text fields): Mod+Z, Mod+Shift+Z / Mod+Y,
  Mod+D, Mod+] / Mod+[ (rotate; Mod+R would hit the default menu's reload). Undo/redo buttons in the
  notebook header. Deleted pages keep their source listed in the in-memory board so undo works
  (the saved file leaves it out).
- **Preferences (F1):** `PreferencesDialog.vue` (gear button on both screens, Mod+,; the only
  place to pick the language) with tabs Appearance, Pens, Input (mouse and touch) and Shortcuts.
  `stores/preferences.ts` holds theme, `invertPages`, the mouse/touch mapping and the pen profile,
  saved in `settings.json` through `settings:get/set-preferences` (types in
  `src/shared/preferences.ts`); loaded before mount, never part of a notebook. `useTheme` toggles
  `.dark` and `.invert-pages` (CSS filter on pages and thumbnails, view only). Presets "Mouse draws"
  (default) and "Mouse navigates"; a second finger cancels a finger stroke. Shortcuts are declared in
  `lib/shortcuts.ts`, which `App.vue` binds and the dialog lists: add new ones there.
- **Pens (F1):** `src/shared/input.ts` (pure) holds `PenSettings`: brand (only a starting profile),
  the `PointerEvent.button` code of each side button (0-3), eraser end, `asMouse` (driver reports the
  pen as a mouse) and an action per input (pan, erase, zoom, pen/highlighter while held, switch
  pen/eraser, undo, redo, none). Without an eraser end, button 2 defaults to erase. Settings from
  before are migrated by `sanitizePenSettings`. `resolvePress` is what `InkLayer.vue` (draw, erase,
  held tools, which never change the active tool) and `PageViewer.vue` (pan, drag to zoom, click
  actions) both ask, so add new actions there. Buttons pressed while another is held arrive as
  `pointermove` (`isPress`); a pen only draws or erases while touching (`inContact`). The middle
  button of a _mouse_ always pans; a pen's is configurable. UI: `PenSettings.vue`, `PenDiagram.vue`
  and `PenTester.vue` (test area and "Detect my pen").
- **Export PDF (F1):** `src/shared/pdf-export.ts` (pure, pdf-lib): pages in notebook order, copied
  with `copyPages` (one call per source) or generated for blank pages, ink as filled vector paths
  (`outlinePath` in `ink.ts`, shared with the canvas; highlighters first, blended). `inkMatrix` maps
  ink coordinates (the page as pdf.js shows it, crop box and `/Rotate` applied) to PDF space; the
  user's rotation is added to `/Rotate`. Duplicated pages get their own `/Contents` before drawing.
  To keep the file small: ink coordinates are written to 0.01 pt; blank pages with the same size,
  template, paper and spacing share one form XObject; and source pages left out of the export are
  emptied before copying, or links to them would bring them along. Links between exported pages
  are kept (`pdf-links.ts`): before `copyPages` their destinations become placeholders, so the
  target is not copied as a loose page, and after it they point at its first exported copy (named
  destinations turn into explicit ones; outlines are not exported).
  XObjects (images, forms) that no exported page of a source uses are removed from its
  `Resources` first (`pdf-resources.ts`), as generators often share one dictionary across pages;
  it pools every `/Name` of the content streams and keeps everything if one cannot be read.
  A source `pdf-lib` cannot copy (owner-password PDF, or one only pdf.js reads) goes out as pictures:
  with a `SourceRasterizer` (`lib/source-raster.ts`, pdf.js at 200 DPI, JPEG) each of its pages becomes
  a page of the view's size with the picture and the vector ink on top, and crops of it are pictures
  too; `picturedSources` lets `ExportPdfDialog.vue` warn first. Without a rasterizer it still fails
  (`ExportError`). `ExportPdfDialog.vue` (header button): all pages or
  a range, with or without annotations, save dialog, then progress with cancel; it runs in the
  renderer, yielding between pages, and `file:write` writes atomically.
- **Unsaved changes (F1):** closing the window, quitting, and New / Open / Close notebook all go
  through `notebookStore.flush()`, which writes pending changes and waits for saves in progress;
  what cannot be saved silently (never-saved notebook, failed save) opens `UnsavedChangesDialog.vue`
  (`composables/useUnsavedGuard.ts`, registered with the store by `setUnsavedPrompt`; with no prompt
  the notebook is kept). Only one switch runs at a time, and a window close takes over a pending
  one. `beforeunload` blocks reloading with unsaved changes. For the window, the main process asks
  first (`app:before-close` / `app:close-reply`, `electron/main/close-guard.ts`); a renderer that
  does not acknowledge within 5 s is closed anyway. E2E tests destroy the windows on teardown to
  skip the dialog. See
  [docs/architecture.md](docs/architecture.md#closing-the-window).
- **Lasso (F2):** tool `lasso` (L; Shift+L switches freeform / rectangle, also a toolbar variant).
  Pure `src/shared/lasso.ts`: hit test (a stroke is selected when at least half of its points are
  inside; a tap takes the topmost stroke), box and resize handles (corners keep proportions, sides
  stretch one axis, never off the page; a handle only wins when closer than the box's middle),
  `transformStrokes` (width follows the mean scale), recolor (highlighter keeps its alpha) and
  `placeStrokes` (paste keeps the on-screen orientation across rotations). `InkLayer.vue` draws the
  path and moves / resizes with a live preview; `SelectionOverlay.vue` only draws the box.
  `stores/selection.ts` holds the selection of one page (it must outlive virtualized pages) and the
  clipboard (in memory, survives switching notebooks, not the system clipboard); changing tool or
  notebook clears the selection. Every change is one undo entry through `editStrokes` /
  `addStrokes`. Keys: Mod+C / X / V, Delete, Escape, bound only while there is something to act on.
  Only strokes have geometry so far: new object kinds (cards F2) need bounds and transforms to be
  selectable. No file format change.
- **Shapes and text (F2):** objects `shape` (line, arrow, rect, ellipse, axes, polygon, curve; stroked,
  `points` per kind) and `text` (box with `x`, `y`, `width`, `font`, `size`, `color`) in
  `src/shared/notebook.ts` (validated; no schema bump). Pure `src/shared/marks.ts`: `shapePath`
  (lines + cubic Béziers that the canvas and the export both draw), `dragPoints` (Shift = square,
  circle, 15° steps), bounds, hit tests, `transformMark`. `src/shared/text.ts` wraps text with the
  metrics of the standard PDF fonts (`text-metrics.ts`, loaded in `main.ts` and before an export),
  so screen and PDF break lines alike; letters outside WinAnsi show on screen but export as `?`.
  Tools `shape` (S; kinds picked on the button, like the eraser) and `text` (T) in `InkLayer.vue`:
  shapes are dragged out; polygon and curve are placed anchor by anchor (`stores/splineDraft.ts`:
  Backspace removes the last anchor, arrows nudge it, Enter / double click / pressing the last
  anchor finishes, pressing the first closes, Escape cancels). Text is typed in place
  (`TextEditor.vue`, draft in `stores/textEdit.ts`, committed on blur / Escape / tool change as one
  undo step); clicking a text with the text tool edits it. Marks are drawn on the pen canvas by
  `drawMarks` (`lib/page-canvas.ts`) above the strokes. The lasso is generic over strokes, shapes and
  text (`objectsInPolygon`, `objectAt`, `transformObjects`, `recolorObject`, `placeObjects` in
  `lasso.ts`; `selection.objects`); the eraser removes marks whole. The toolbar's font, size and
  color act on the text being typed or selected (`selection.restyleText`). Format notes in
  [docs/file-format.md](docs/file-format.md).
- **Crop region (F2):** tool `crop` (C; `InkLayer.vue` drags the region on a PDF page, with a veil
  over the rest). The region goes to the selection clipboard (`selection.copyCrop`), not to the
  board; Mod+V (or the toolbar button) pastes it on any page as a `crop` object
  (`src/shared/notebook.ts`: `source` + `sourcePage` + `rect`, placed at `x`, `y`, `width`,
  `height`; validated, no schema bump). It is not a `MarkObject`: pure geometry in
  `src/shared/crop.ts`, and the lasso treats it like a text box (`Selectable`; move, resize,
  delete; no color). A crop keeps its source page alive when saving (`compact-sources.ts`
  counts and renumbers it), so deleting the PDF page it came from is safe. On screen
  `PageRenderer.renderCrop` makes pdf.js draw the region itself at the zoom needed (not cut from
  the page bitmap), cached by `crop:<hash>:<page>:<rect>`; `PageCanvas.vue` has a crop layer under
  the ink. Export (`cropDrawer` in `pdf-export.ts`): `embedPage` with an identity matrix and the
  region as bounding box, `cropMatrix` places it, drawn under the ink and exported even without
  annotations. The eraser leaves crops alone (the user writes over them); they go with the lasso.
  Crops are not drawn in the recent-notebook image. Pasting into a notebook without the same
  source PDF skips the crop. Format notes in [docs/file-format.md](docs/file-format.md#crops).
- **Markdown (F2):** object `markdown` (`kind` block / formula / page; `x`, `y`, `width`, `height`,
  `markdown`, `fontSize`, optional `border: false` to drop a block's card; validated in `src/shared/notebook.ts`, no schema bump). Geometry in
  `src/shared/markdown-block.ts` (like `crop.ts`; a formula scales its font with the box); the lasso
  treats it as a `Selectable` (move, resize, delete, copy). Tool `move` (V, like Figma: pressing an object selects it and the same drag moves it, handles resize, a
  press on empty paper drags a rectangle; the lasso does the same on an already selected object). Two
  taps (not a press that drags) on a block edit it. Layers: `src/shared/layers.ts` (`reorderObjects`; list order is drawing order, an object moves among those of
  its own layer) behind the toolbar's four buttons and `]` / `[`. Tool `block` (B; a drag draws the box, a
  click on a block edits it, a double click edits with the lasso) and quick "Formula" (F or the toolbar
  button: a borderless `$$ $$` block sized to its LaTeX). A **Markdown page** is a blank page plus one
  `page` block (`notebookStore.addBlankPageQuick('markdown')`, one undo step). The editor is md-editor-v3
  configured offline in `lib/markdown/setup.ts` (KaTeX, highlight.js, mermaid, loaded on first use;
  `markdown.css` dresses it with the app fonts and paper colors). `MarkdownBlocks.vue` draws the blocks
  as DOM in the `PageCanvas` slot (under the ink canvases, never taking pointer events);
  `MarkdownBlockEditor.vue` + `stores/markdownEdit.ts` edit in place (committed on Escape / blur / tool
  change as one undo step). Export (`src/shared/markdown-export.ts`, fed by `lib/markdown/export.ts`):
  formula blocks are **vector paths** (KaTeX cannot emit outlines, so `lib/math-svg.ts` typesets the same
  TeX with MathJax and `math-vector.ts` flattens its SVG); other blocks are a 4x PNG of the preview
  (`lib/markdown/raster.ts`, SVG `foreignObject` with inlined fonts). Thumbnails draw each block as a small cached picture on a canvas layer of `PageCanvas.vue` (`blocks` prop, `data-layer="markdown"`; no editor is mounted per thumbnail): `lib/markdown/block-bitmaps.ts` renders blocks one at a time through `renderBlockCanvas` (`raster.ts`, 1 px/pt) and caches them by kind, border, size, font size and text, so an edit renders a new picture; the shared cache is `lib/markdown/thumb.ts`. The dark-pages inversion covers it like the rest of the thumbnail.
  Format notes in [docs/file-format.md](docs/file-format.md#markdown-blocks).
- **Images (F4):** object `image` (`asset` = SHA-256 of the bytes, `mime` png / jpeg / webp / svg, box `x`, `y`, `width`,
  `height`, `rotation` in quarter turns; validated in `src/shared/notebook.ts`, no schema bump). The bytes are the archive entry
  `assets/<hash>`: dedup by hash, only assets some image uses are written (`usedAssets` in `notebook-archive.ts`, passed
  through `compactSources`); the main-process session keeps all of them (`addAsset`, IPC `notebook:add-asset`) and
  the renderer store has `assets` + `lib/image-assets.ts` (bytes by hash, decoded `HTMLImageElement` cache). Pure
  `src/shared/image.ts` (format sniffing, `placeImage`, `rotateImage`, `imageMatrix`, `jpegOrientation`); the box geometry
  is the crop's (`crop.ts` is generic over any `x/y/width/height`), so the lasso/move tool select, move and resize it
  with the crops (`PlacedObject` = crop | image flows through `cropsByPage`, `PageCanvas` paints both under the ink,
  thumbnails included). Ways in: header "Image" button (IPC `dialog:open-images`), Mod+V (`selection.pasteAny`: a
  picture on the system clipboard, or picture files copied in a file manager (they arrive as `file://` paths, read in `electron/main/clipboard-files.ts`), via IPC `clipboard:read-images`, wins over the in-app clipboard, and an in-app
  copy clears the system one) and dropping files on the notebook (`NotebookPage.vue` splits pictures from PDFs by
  their bytes). A new picture is shrunk to 60% of the page and selected; rotate with the toolbar buttons (90° steps, no
  free rotation). Copy/paste across notebooks re-adds the asset (`notebook.ensureAsset`). Export:
  `src/shared/image-export.ts` embeds PNG/JPEG, and WebP / SVG / turned JPEGs through the renderer's
  `rasterizePicture` (`lib/image-raster.ts`); exported even without annotations. The recent-notebook image does not show
  pictures. Format notes in [docs/file-format.md](docs/file-format.md#images).
- **PDF outline (F4):** the column left of the pages is `SidePanel.vue`, with tabs Pages
  (`ThumbnailStrip.vue`) and Outline (`OutlinePanel.vue`; tab kept in `stores/viewer.ts`). A save
  drops the bookmarks of a compacted PDF, so the outline is stored on the source
  (`NotebookSource.outline`, types and pure tree helpers in `src/shared/outline.ts`): read with
  pdf.js (`lib/pdf-outline.ts`) by the import dialog, renumbered by `compact-sources.ts`, and
  backfilled for sources without it by `composables/useOutlineBackfill.ts`
  (`notebook.setSourceOutline`, which is not an edit). An entry goes to the first notebook page
  showing its source page and is `aria-disabled` with a tooltip when there is none; entries are
  only PDFs with pages and an outline are listed,
  grouped when there is more than one. `viewer.requestScroll()` scrolls even when the
  current page does not change. Format notes in
  [docs/file-format.md](docs/file-format.md#source-outlines).
- **PDF links (F4):** `LinkLayer.vue` outlines the link annotations of PDF pages (`lib/page-links.ts`,
  `PageRenderer.links`) and takes **no pointer events**, so drawing is never affected;
  `composables/usePageLinks.ts` (used by `PageViewer.vue`) finds them by position. A tap follows one
  when the press would pan (hand tool, mouse/finger set to navigate), or Ctrl/Cmd+click with any
  tool (stopped before `InkLayer`); hover shows the destination. Internal links go to the first
  notebook page of the source page (`firstPagesBySource` in `src/shared/links.ts`, shared with the
  outline) or say it is not there. External ones are confirmed (`ExternalLinkDialog.vue`) and opened
  by IPC `shell:open-external`; only `http`, `https`, `mailto` (`externalUrl`, checked in both
  processes). `compact-sources.ts` uses `detachLinks` / `attachLinks` so links survive a save.
- **PDF search (F3):** Mod+F or the header button opens `SearchBar.vue` over the viewer; Enter /
  Shift+Enter and F3 / Shift+F3 step (wrapping), Escape closes. Only the text of PDF pages (not text
  boxes, Markdown blocks or crops). `lib/page-text.ts` reads runs with pdf.js `getTextContent` (in
  pdf.js's worker, there is no other) from the current page on, only while the bar is open; pure
  `src/shared/text-search.ts` ignores case and accents, joins hyphenated line ends and maps matches to
  boxes (widths estimated with Helvetica metrics). `stores/search.ts` keeps the text and lists matches
  in notebook order; `SearchLayer.vue` draws them without pointer events; `viewer.reveal()` makes
  `PageViewer.vue` scroll to one. Nothing is saved in the file.
