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

- `IpcInvokeMap` maps each channel to its argument tuple and result type.
- `InkfoldApi` is the shape of `window.api`, with one method per channel.
- In the main process, `handle(channel, handler)` in `electron/main/ipc.ts` registers handlers
  with the right types.

Current channels: `dialog:open-file`, `dialog:save-file`, `dialog:open-pdfs`, `file:read`, `file:write`,
`settings:get-locale`, `settings:set-locale`, `notebook:create`, `notebook:open`, `notebook:save`,
`notebook:close`, `notebook:add-source`, `recents:list`, `recents:remove` and `recents:set-thumbnail`. To add one, extend `IpcInvokeMap` and
`IPC_CHANNELS`, implement the handler in `ipc.ts`, and expose it in the preload and `InkfoldApi`.

User settings (currently the chosen language) are stored by `electron/main/settings.ts` in
`settings.json` inside Electron's `userData` folder, written atomically and sanitized on read.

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
already stacks them; the ink and objects layers are filled by their own features:

1. **PDF layer:** the source page rendered by pdf.js (or a blank-page pattern), cached as a bitmap.
2. **Ink layer:** committed strokes, stored as vectors (points, pressure, style) and drawn with
   perfect-freehand.
3. **Active stroke layer:** a separate canvas for the stroke being drawn, so low latency does not
   depend on redrawing the page.
4. **Objects layer:** shapes, text and other objects added to the page.

Strokes stay vectors all the way to the exported PDF, where they become paths.
