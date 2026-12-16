# Architecture

Inkfold is an Electron app with three code areas:

| Area         | Path                | Runs in                      |
| ------------ | ------------------- | ---------------------------- |
| Main process | `electron/main/`    | Node.js, full system access  |
| Preload      | `electron/preload/` | Isolated bridge (sandboxed)  |
| Renderer     | `src/renderer/src/` | Chromium, Vue 3 app, no Node |
| Shared types | `src/shared/`       | Imported by all three        |

## Processes and security

The window is created with `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`.
The renderer never touches Node or the file system directly. Everything it needs from the system
goes through the preload script, which exposes a small typed API as `window.api` with
`contextBridge`. External links open in the system browser through `setWindowOpenHandler`.

## IPC

The IPC contract lives in [`src/shared/ipc.ts`](../src/shared/ipc.ts) and is shared by all three
areas, so channels, arguments and results are type-checked end to end:

- `IpcInvokeMap` maps each invoke channel (renderer -> main) to its argument tuple and result type.
- `IpcEventMap` does the same for event channels (main -> renderer, no response).
- `InkfoldApi` is the shape of `window.api`, with one method per channel.
- In the main process, `handle(channel, handler)` in `electron/main/ipc.ts` registers handlers
  with the right types.

Current invoke channels: `app:close-reply`, `dialog:open-file`, `dialog:save-file`, `dialog:open-pdfs`, `shell:open-external`, `file:read`, `file:write`,
`settings:get-locale`, `settings:set-locale`, `settings:get-preferences`, `settings:set-preferences`, `notebook:create`, `notebook:open`, `notebook:save`,
`notebook:close`, `notebook:add-source`, `recents:list`, `recents:remove`, `recents:set-thumbnail`, `recents:reveal`, `recents:copy-path`, `notebook:rename`,
`notebook:duplicate`, `notebook:trash` and `app:take-open-request`. To add one, extend `IpcInvokeMap` and
`IPC_CHANNELS`, implement the handler in `ipc.ts`, and expose it in the preload and `InkfoldApi`.

The event channels are `app:before-close` and `app:open-requested`. The preload exposes them as
`window.api.onBeforeClose(handler)` and `onOpenRequested(handler)`, which return an unsubscribe
function and never pass Electron's event object to the page.

## Opening files from the system

The app runs as a single instance (`requestSingleInstanceLock`). On start, `electron/main/index.ts`
looks for an existing file in the command line (`open-request.ts`; paths or `file://` URLs, any
extension). A second start sends that path to the running instance and quits. Main keeps the last
request until the renderer takes it with `app:take-open-request`: on mount, and on each
`app:open-requested` (`composables/useOpenRequests.ts`). It opens through the store's `open`, so
unsaved changes are saved or asked about first; a request that arrives while another switch is
running is dropped, and only the first of several files is opened. The lock is per `userData`
folder, so `pnpm dev` does not start while the installed app is running.

The `.deb` registers the type and its document icon (`deb.fpm` in `electron-builder.yml`); on
Windows the NSIS installer registers the extension with `resources/document.ico`. The document icons
are generated from `resources/document.svg` by `scripts/make-document-icons.mjs`.

## Closing the window

Closing the window or quitting is held until the renderer has dealt with unsaved changes:

1. `electron/main/close-guard.ts` prevents the `close` and sends `app:before-close` with a request id.
2. The renderer (`composables/useUnsavedGuard.ts`) answers `wait` at once. If it does not within 5 s
   (hung or crashed), the window is destroyed. After `wait` there is no time limit; closing again
   asks again and restarts the 5 s.
3. It writes pending changes (`notebookStore.flush()`). Changes that cannot be saved silently (a
   never-saved notebook, or a failed save) open a Save / Don't save / Cancel dialog.
4. It answers `close` or `cancel`. When the app was quitting, main calls `app.quit()` again, since
   preventing a `close` cancels the quit.

New, Open and Close notebook use the same flush and dialog inside the renderer (`create`, `open`
and `close` in `stores/notebook.ts`), one at a time; a window close requested while one of them is
asking takes over. Reloading the page is blocked by `beforeunload` while there are unsaved changes
(the guarded close destroys the window, so it is not affected).

## Preferences

User settings (language, theme, page inversion and what each input does) are stored by
`electron/main/settings.ts` in `settings.json` inside Electron's `userData` folder, written
atomically, one update at a time, and sanitized on read. They never go into a notebook. The renderer
loads them in `stores/preferences.ts` before mounting.

`src/shared/input.ts` is the single place that turns a pointer event into an action (draw, erase,
move the page, nothing). `InkLayer.vue` takes the presses that draw or erase and `PageViewer.vue`
the ones that pan, so both must ask it. The middle button and Space+drag always pan.

## Notebooks

Open notebooks are sessions in the main process (`electron/main/notebook-service.ts`): it reads and
writes the `.inkfold` archive (`notebook-archive.ts`, atomic writes in `atomic-write.ts`) and keeps
each notebook's path and source PDFs. The renderer's `stores/notebook.ts` holds the editable board,
tracks the save state and autosaves; it sends only the board back when saving. The recent list is
`recents.json` in `userData` (`recents.ts`). The format is described in
[file-format.md](file-format.md).

## Renderer

- **Components:** feature components in `src/renderer/src/components/`; design system primitives
  (Button, Dialog, Tabs, Toolbar, ...) in `components/ui/`, built on reka-ui.
- **Styling:** design tokens in `styles/tokens.css` (light theme in `:root`, dark in `.dark`);
  `useTheme` toggles the `dark` class on `<html>`.
- **State:** Pinia stores in `stores/`.
- **i18n:** vue-i18n with one JSON file per locale in `locales/`; see [i18n.md](i18n.md).
- **Dev catalog:** `#/catalog` shows every base component; it is excluded from production builds.

## Page viewer

`PageViewer.vue` and `ThumbnailStrip.vue` mount only the pages near the visible area. The geometry
(page positions, visible range, current page, fit zoom and the anchor that keeps the point under the
cursor still while zooming) is pure code in `lib/viewer-layout.ts`. One `PageRenderer`
(`lib/page-renderer.ts`) per open notebook loads each source PDF once, reads page sizes before
drawing and keeps rendered bitmaps in an LRU cache bounded by pixel count. Bitmaps are rendered at
the device pixel ratio, rounded up to a width step so small zoom changes reuse them; while a sharper
one renders, the best cached copy is shown stretched.

## Page rendering layers

Each notebook page is drawn as stacked layers, so that the cost of each stays low. The viewer
already stacks them; the objects layer is filled by its own features, and the links of a PDF page
(below) sit under the drawing layer:

1. **PDF layer:** the source page rendered by pdf.js (or a blank-page pattern), cached as a bitmap.
2. **Ink layers:** committed strokes, stored as vectors (points, pressure, style) and filled with
   the outlines of perfect-freehand (`src/shared/ink.ts`). Highlighters have their own canvas under
   the pen, blended with the page by CSS (`multiply`, or `screen` on dark paper) so text stays
   readable.
3. **Objects layer:** shapes and text boxes (`src/shared/marks.ts`, `text.ts`), drawn by
   `drawMarks` on the pen canvas above the strokes; other objects added to the page.
4. **Drawing layer** (`InkLayer.vue`): a separate canvas for the stroke being drawn, painted inside
   the pointer event so it reaches the screen in the same frame, without redrawing the page. It
   also is the eraser: a gesture previews what is left and becomes one undo step when it ends.

Strokes stay vectors all the way to the exported PDF, where they become paths.

### PDF links

`LinkLayer.vue` places each link of a PDF page (`lib/page-links.ts`, read with pdf.js) under the
drawing layer. It takes no pointer events, so the pen draws over a link as over paper:
`composables/usePageLinks.ts` finds the link under a press by position. A tap follows it when the
press would move the page (hand tool, mouse or finger set to navigate) or with Ctrl/Cmd held.
Web and mail addresses are confirmed first and opened over `shell:open-external`; only `http`,
`https` and `mailto` are accepted (`externalUrl` in `src/shared/links.ts`), checked again in the
main process.
