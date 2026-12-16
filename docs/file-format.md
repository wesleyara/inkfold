# The `.inkfold` file format

> **Status:** schema version 1, implemented in F1. The code is the reference
> ([`src/shared/notebook.ts`](../src/shared/notebook.ts) for the schema,
> [`electron/main/notebook-archive.ts`](../electron/main/notebook-archive.ts) for the archive);
> keep this page in step with it.

A notebook is a single self-contained file with the `.inkfold` extension: a ZIP archive.

```
notebook.inkfold
├── mimetype                # "application/x-inkfold", first entry, stored uncompressed
├── board.json              # notebook structure (schema below), deflated
├── sources/
│   └── <hash>.pdf          # each imported PDF, copied in, stored uncompressed
└── assets/
    └── <hash>              # each picture an `image` object uses, stored uncompressed
```

### Recognizing the file

The system type is `application/x-inkfold`. As in EPUB and ODF, the first entry is `mimetype`,
stored without compression or extra field, so the type can be read from the file's first bytes even
without the extension: `PK\x03\x04` at offset 0 and `mimetypeapplication/x-inkfold` at offset 30.
The Linux package declares that rule in
[`resources/linux/inkfold-mime.xml`](../resources/linux/inkfold-mime.xml). The app does not require
the entry: notebooks saved by older builds, without it, open and get it on their next save.

### Sources

Source PDFs are copied into the archive and named by the SHA-256 of the stored bytes (lowercase
hex), so a notebook keeps working when the original files move or disappear. Only sources listed in
`board.json` are written, and the same hash is never listed twice.

### Only the used pages are stored

On every save the main process writes each source with just the pages some notebook page uses:

- a source no page uses is left out of `board.json` and of the archive;
- a page a `crop` object cuts from counts as used, even when no notebook page shows it any more
  (the crop's `source` and `sourcePage` are renumbered like a page's);
- a source with every page used is written byte for byte;
- otherwise a new PDF holds the used pages, in the original order. `hash` and `pageCount` describe
  this new PDF, and `sourcePage` refers to it (renumbered from 1). `name` stays the original file's
  name. Source and page ids do not change.

This happens only in the file. While the notebook is open, the app keeps the whole PDFs, so undo can
bring pages back and the next save includes them again. After reopening, the compacted PDF is the
source: importing more pages of the original file adds a second source (sources that end up with
identical bytes are merged, so their pages share one id).

Limits:

- Copying pages drops bookmarks. They are kept in the source's `outline` (see below).
- Links between the stored pages are kept, named destinations becoming explicit ones. A link to a
  page that is left out leads nowhere after reopening. A notebook compacted by an older build has
  already lost its named links.
- Resources shared by many pages (a large font, for example) are kept whole.
- A PDF is stored whole when its pages cannot be copied safely (encrypted, damaged, layers hidden by
  default, or form fields drawn by the viewer).
- A notebook saved by an older build is compacted on its next save with changes.

## `board.json`

```jsonc
{
  "schemaVersion": 2,
  "sources": [{ "id": "…", "hash": "<sha-256 hex>", "name": "exam.pdf", "pageCount": 12 }],
  "pages": [
    // a page taken from a source PDF (sourcePage is 1-based)
    { "id": "…", "type": "pdf", "source": "<source id>", "sourcePage": 3, "rotation": 0 },
    // a blank page with a template; size is [width, height] in PDF points
    {
      "id": "…",
      "type": "blank",
      "template": "grid",
      "size": [595.28, 841.89],
      "rotation": 0,
      "background": "#fff8e1", // optional paper color, default white
      "spacing": 20, // optional distance between lines or dots, in points
    },
  ],
  "objects": [
    // a pen or highlighter stroke; points are [x, y, pressure] in unrotated page points
    {
      "id": "…",
      "type": "stroke",
      "page": "<page id>",
      "tool": "pen",
      "color": "#2c55c9",
      "width": 2.5,
      "points": [[10.5, 20.25, 0.5]],
    },
    // a vector shape; see "Shapes" below for what `points` mean
    {
      "id": "…",
      "type": "shape",
      "page": "<page id>",
      "shape": "arrow",
      "color": "#c0392b",
      "width": 2.4,
      "points": [
        [40, 60],
        [200, 60],
      ],
    },
    // a text box; the text wraps at `width`
    {
      "id": "…",
      "type": "text",
      "page": "<page id>",
      "x": 40,
      "y": 100,
      "width": 220,
      "text": "Answer: 42",
      "font": "sans",
      "size": 14,
      "color": "#1d2330",
    },
    // a region of a source page, placed on this page (a question pasted on a blank page, say)
    {
      "id": "…",
      "type": "crop",
      "page": "<page id>",
      "source": "<source id>",
      "sourcePage": 2,
      "rect": [36, 120, 300, 160],
      "x": 40,
      "y": 300,
      "width": 300,
      "height": 160,
    },
  ],
  "tags": [{ "id": "…", "name": "Review", "color": "#ff0000" }],
  "preferences": {},
}
```

Field rules (checked when a notebook is opened):

| Field          | Rule                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`           | Non-empty string, unique within its collection.                                                                                                                                |
| `layers`       | Optional on a page: see "Page layers".                                                                                                                                         |
| object `layer` | Optional id of a layer of the object's page; the default layer (`layer-1`) when absent.                                                                                        |
| `rotation`     | `0`, `90`, `180` or `270` (defaults to `0`).                                                                                                                                   |
| `pdf` page     | `source` must name a source; `sourcePage` between 1 and that source's `pageCount`.                                                                                             |
| `blank` page   | `template` is a non-empty string; both sizes are positive numbers; optional `background` is `#rrggbb` and `spacing` a positive number.                                         |
| object `page`  | Must name a page. Order in the array is drawing order.                                                                                                                         |
| `stroke`       | `tool` is `pen` or `highlighter`; `color` is `#rrggbb` or `#rrggbbaa`; `width` > 0.                                                                                            |
| `shape`        | `shape` is a known kind (below); `color` is `#rrggbb`; `width` > 0; `points` are `[x, y]` pairs, as many as the kind needs.                                                    |
| `text`         | `x`, `y` numbers; `width` and `size` > 0; `text` a string; `font` is `sans`, `serif` or `mono`; `color` is `#rrggbb`.                                                          |
| `crop`         | `source` must name a source; `sourcePage` an integer between 1 and its `pageCount`; `rect` is `[x, y, width, height]` with a size; `x`, `y` numbers; `width` and `height` > 0. |
| other objects  | Object kinds this build does not know are kept untouched, so saving does not lose them.                                                                                        |
| `preferences`  | Object; keys are defined by the features that use them (`blankPage`: options last used in the blank page dialog).                                                              |
| collections    | `sources`, `pages`, `objects` and `tags` may be omitted (read as empty); unknown top-level keys are dropped.                                                                   |

### Source outlines

A source may carry `outline`, the table of contents of its PDF, read at import while the whole PDF
is at hand:

```json
"outline": [
  { "title": "Chapter 1", "page": 1, "collapsed": true,
    "children": [{ "title": "Section 1.1", "page": null }] }
]
```

- `page` is a 1-based page of the source, renumbered with the pages on save; `null` when the entry
  has no page in the stored PDF (not imported, a web link, a broken destination).
- `collapsed` and `children` are optional.
- Reading is lenient: a broken entry is skipped. An empty outline is not written. A source without
  `outline` gets it read from its PDF when opened, without counting as a change. A notebook
  compacted by an older build has no bookmarks left to read.

### Page layers

A page can carry `layers`, bottom to top:

```json
"layers": [{ "id": "layer-1" }, { "id": "layer-2", "name": "Answers", "hidden": true }]
```

- `id` is unique within the page only. `name` is optional (the app shows "Layer n" without one);
  `hidden` and `locked` are only written when `true`.
- Without `layers` the page has one layer, `layer-1`. An object without `layer` is on it.
- A layer that is `hidden` is not drawn on screen, in thumbnails or in the export (unless the user
  asks to include hidden layers). Objects on a hidden or `locked` layer cannot be changed.
- Layers order objects **of the same kind**: kinds keep their own stacking (Markdown blocks and
  crops or pictures under the ink, shapes and text on top), and within a kind lower layers are drawn
  first.
- Reading is lenient: a broken layer entry is skipped, and an object naming a layer its page does
  not have goes to the default layer, or to the bottom one if the page has no default.
- The layer being drawn on is not stored.

### Strokes

`points` hold the center line; the outline is computed from them (`strokeOutline` in
[`src/shared/ink.ts`](../src/shared/ink.ts)), so it is not stored. `pressure` goes from 0 to 1 and
changes the width of `pen` strokes only; devices that report none (a mouse) and pens with pressure
sensitivity turned off store `0.5`, which draws at exactly `width`. `highlighter` strokes are drawn
under the pen ones, blended with the page (`multiply`, or `screen` on dark paper); this build writes
them with an alpha (`#rrggbb8c`). Erasing part of a stroke replaces it with the remaining pieces,
each an ordinary stroke.

### Shapes

Shapes are stroked, never filled, with a round pen of constant `width`. The geometry is generated
from `points` by `shapePath` in [`src/shared/marks.ts`](../src/shared/marks.ts), as lines and cubic
Béziers; the canvas and the PDF export draw that same path, so the two look alike.

| `shape`            | `points`                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `line`, `arrow`    | Start and end (exactly 2). The arrowhead is two barbs at the end.                                                              |
| `rect`, `ellipse`  | Two opposite corners (exactly 2); an ellipse fills that box.                                                                   |
| `axes`             | The origin and the far end of both axes (exactly 2). Arrowheads and ticks every 24 pt.                                         |
| `polygon`, `curve` | The anchors, 2 or more. `curve` is a smooth Catmull-Rom curve through them; `closed: true` joins the last anchor to the first. |

### Text boxes

The top left corner of the box is at `x`, `y`. Lines wrap at `width` and break at newlines; line
spacing is 1.25 times `size`. The fonts are the standard PDF fonts (`sans` is Helvetica, `serif`
Times, `mono` Courier), and the line breaks are computed with their metrics
(`layoutText` in [`src/shared/text.ts`](../src/shared/text.ts)), so the screen and the export wrap
alike. These fonts hold Western European letters only: other characters show on screen but are
written as `?` in the exported PDF.

Shapes and text boxes need no schema change (`schemaVersion` stays 1): an older build keeps them as
unknown objects. They are drawn above the strokes of their page, in the order of the array.

### Assets

Pictures placed on pages (`image` objects) are stored as `assets/<hash>`, named by the SHA-256 of
their bytes (lowercase hex, no extension: the format is the object's `mime`). The same picture
placed or pasted any number of times is stored once. Only assets some `image` object uses are
written; one that is no longer used is dropped on the next save (the open notebook keeps the bytes
so undo can bring it back). A missing asset, or one whose bytes do not match its name, makes the
file `corrupt`.

### Images

An `image` is a picture (PNG, JPEG, WebP or SVG) placed on a page.

- `asset` is the hash of the picture's bytes and names the entry in `assets/`; `mime` is one of
  `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`.
- `x`, `y`, `width` and `height` are the box as it shows on `page` (unrotated page points, like
  every object). Resizing keeps the proportions at the corners and stretches at the sides.
- `rotation` (0, 90, 180 or 270, omitted when 0) turns the picture clockwise inside its box. A
  quarter turn swaps the box's width and height around its center, so the picture is not distorted.
- It has no color. It is drawn above the paper and under the ink of its page, in list order with the
  crops.
- Export: PNG and JPEG are embedded as they are (`embedPng` / `embedJpg`, shared by every image with
  the same asset); WebP, SVG and JPEGs with an EXIF orientation are drawn from a PNG the renderer
  makes (at most 3000 px on the long side). It is exported also when annotations are left out.
- The recent-notebook image does not show pictures yet.

Adding `image` and `assets/` needs no schema change (`schemaVersion` stays 1): a notebook from
before opens as it is, with no assets. An older build keeps an `image` as an unknown object, but
does not copy `assets/` on its next save, so the picture would be lost.

### Crops

A `crop` is a region of a PDF page placed on a page of the notebook, drawn as the PDF itself, not as
a picture: sharp at any zoom and in the exported PDF. It refers to its origin by `source` and
`sourcePage` (1-based, like a `pdf` page) and not to a notebook page, so it survives that page being
deleted.

- `rect` is the region in points of the source page as a viewer shows it: crop box and `/Rotate`
  applied, origin at the top left, y down. These are the coordinates the ink of that page uses.
- `x`, `y`, `width` and `height` are where it lands on `page` (unrotated page points, like every
  object). They may differ from `rect`'s size: resizing stretches the region.
- It has no color. It is drawn above the paper and under the ink of its page.
- Export: the region is embedded as a Form XObject clipped to `rect` (`embedPage` with a bounding
  box) and drawn under the page's ink. It is exported also when annotations are left out, since
  it is content of the page. Identical regions share one form.
- Pasting a crop into another notebook only works when that notebook holds the same source PDF
  (same id and hash); otherwise it is skipped.

A crop needed no schema change. An older build keeps it as an unknown
object, but does not know that it needs its source page, so it may drop that page on the next save.

### Markdown blocks

A `markdown` object is a box of Markdown (headings, lists, code, LaTeX, mermaid diagrams) placed on
a page. It is stored as the source text; what the page shows is rendered from it.

```json
{
  "id": "…",
  "type": "markdown",
  "page": "…",
  "kind": "block",
  "x": 40,
  "y": 40,
  "width": 240,
  "height": 120,
  "markdown": "# Notes\n\n$$e^{i\\pi}+1=0$$",
  "fontSize": 12
}
```

- `kind` is `block` (a card with a border), `formula` (no background; sized to its LaTeX; resizing
  scales `fontSize` with the box, so the text grows) or `page`. A **Markdown page** is an ordinary
  `blank` page (plain template) with one `page` block that fills it inside a 36 pt margin: there is
  no separate page type.
- `border` (optional, `block` only): `false` takes off the card (border and white paper), leaving the
  text on the page.
- `x`, `y`, `width`, `height` are in unrotated page points like every object; `fontSize` is the base
  size of the text in points (headings and code scale from it).
- It has no color: it sits on the paper, in ink colors that do not change with the app theme. It is
  drawn above the PDF and under the ink of its page, so ink written over it stays visible.
- On screen KaTeX renders the formulas, highlight.js the code and mermaid the diagrams, all bundled
  (nothing is fetched).
- Export: a `formula` block is drawn as **vector paths**: MathJax typesets the same TeX to SVG with
  one outline per glyph, `src/shared/math-vector.ts` flattens it and `markdown-export.ts` emits PDF
  path operators, so it is sharp at any zoom. Any other block is exported as a PNG of its rendered
  preview (4 px per point), embedded as an image. Blocks are page content: exported even when
  annotations are left out.
- A formula block that holds invalid LaTeX is exported as a picture like the others.

A `markdown` needed no schema change. An older build keeps it as an unknown
object and writes it back unchanged.

### Blank page templates

`template` is one of `plain`, `lined`, `grid`, `dotted` or `millimeter`; an unknown value is drawn as
`plain`. The pattern is not stored: it is generated from the page size, `spacing` and `background` by
`buildPattern` in [`src/shared/page-template.ts`](../src/shared/page-template.ts), as vector lines and
dots in page points. The canvas and the PDF export draw those same primitives. `spacing` only affects
`lined`, `grid` and `dotted`; `millimeter` is always 1 mm with stronger lines every 5 and 10 mm.

## Versioning and migrations

`schemaVersion` is an integer, currently `2`. When a notebook is opened it is migrated step by step
(`MIGRATIONS[n]` turns version `n` into `n + 1`) and then validated. Any breaking change to the
schema bumps `CURRENT_SCHEMA_VERSION` and adds a migration with a test.

- **2** added page layers. A version 1 board needs no rewrite (no `layers` means one layer holding
  everything); the bump stops older builds, which would drop the layers on save, from opening it.

## Errors when opening

A file that cannot be used never crashes the app; the start screen shows a friendly message for one
of these codes:

| Code            | Meaning                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| `not-found`     | The file was moved or deleted (it can be removed from the recent list).                               |
| `unreadable`    | The file exists but could not be read (permissions, I/O error).                                       |
| `corrupt`       | Not a ZIP, no or invalid `board.json`, missing source, or a source whose bytes do not match its hash. |
| `newer-version` | `schemaVersion` is newer than this build understands.                                                 |

## Saving

- **Atomic:** the archive is written to a temp file next to the target
  (`.<name>.inkfold.<random>.tmp`), flushed to disk, and renamed over the target. A crash in the
  middle of a save leaves the previous file intact; a leftover temp file is ignored.
- **Autosave:** once a notebook has a file, changes are saved 1.5 s after the last edit. A new
  notebook is only written when the user saves it (Save / Save as, `Ctrl+S` / `Ctrl+Shift+S`).
- The main process keeps each open notebook's source PDFs, so autosave sends only `board.json`
  over IPC. The compacted PDFs are cached until the set of used pages changes.

## Recent notebooks

Not part of the file: the start screen's list lives in `recents.json` in the user data folder (up
to 12 entries: path, last opened date and a small PNG of the first page).
