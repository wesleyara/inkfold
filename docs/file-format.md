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
└── sources/
    └── <hash>.pdf          # each imported PDF, copied in, stored uncompressed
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
- a source with every page used is written byte for byte;
- otherwise a new PDF holds the used pages, in the original order. `hash` and `pageCount` describe
  this new PDF, and `sourcePage` refers to it (renumbered from 1). `name` stays the original file's
  name. Source and page ids do not change.

This happens only in the file. While the notebook is open, the app keeps the whole PDFs, so undo can
bring pages back and the next save includes them again. After reopening, the compacted PDF is the
source: importing more pages of the original file adds a second source (sources that end up with
identical bytes are merged, so their pages share one id).

Limits:

- Copying pages drops bookmarks and links between pages, which Inkfold does not use.
- Resources shared by many pages (a large font, for example) are kept whole.
- A PDF is stored whole when its pages cannot be copied safely (encrypted, damaged, layers hidden by
  default, or form fields drawn by the viewer).
- A notebook saved by an older build is compacted on its next save with changes.

## `board.json`

```jsonc
{
  "schemaVersion": 1,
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
  ],
  "tags": [{ "id": "…", "name": "Review", "color": "#ff0000" }],
  "preferences": {},
}
```

Field rules (checked when a notebook is opened):

| Field         | Rule                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | Non-empty string, unique within its collection.                                                                                        |
| `rotation`    | `0`, `90`, `180` or `270` (defaults to `0`).                                                                                           |
| `pdf` page    | `source` must name a source; `sourcePage` between 1 and that source's `pageCount`.                                                     |
| `blank` page  | `template` is a non-empty string; both sizes are positive numbers; optional `background` is `#rrggbb` and `spacing` a positive number. |
| object `page` | Must name a page. Order in the array is drawing order.                                                                                 |
| `stroke`      | `tool` is `pen` or `highlighter`; `color` is `#rrggbb` or `#rrggbbaa`; `width` > 0.                                                    |
| other objects | Object kinds this build does not know are kept untouched, so saving does not lose them.                                                |
| `preferences` | Object; keys are defined by the features that use them (`blankPage`: last blank page options).                                         |
| collections   | `sources`, `pages`, `objects` and `tags` may be omitted (read as empty); unknown top-level keys are dropped.                           |

### Strokes

`points` hold the center line; the outline is computed from them (`strokeOutline` in
[`src/shared/ink.ts`](../src/shared/ink.ts)), so it is not stored. `pressure` goes from 0 to 1 and
changes the width of `pen` strokes only; devices that report none (a mouse) and pens with pressure
sensitivity turned off store `0.5`, which draws at exactly `width`. `highlighter` strokes are drawn
under the pen ones, blended with the page (`multiply`, or `screen` on dark paper); this build writes
them with an alpha (`#rrggbb8c`). Erasing part of a stroke replaces it with the remaining pieces,
each an ordinary stroke.

### Blank page templates

`template` is one of `plain`, `lined`, `grid`, `dotted` or `millimeter`; an unknown value is drawn as
`plain`. The pattern is not stored: it is generated from the page size, `spacing` and `background` by
`buildPattern` in [`src/shared/page-template.ts`](../src/shared/page-template.ts), as vector lines and
dots in page points. The canvas and the PDF export draw those same primitives. `spacing` only affects
`lined`, `grid` and `dotted`; `millimeter` is always 1 mm with stronger lines every 5 and 10 mm.

## Versioning and migrations

`schemaVersion` is an integer, currently `1`. When a notebook is opened it is migrated step by step
(`MIGRATIONS[n]` turns version `n` into `n + 1`) and then validated. Any breaking change to the
schema bumps `CURRENT_SCHEMA_VERSION` and adds a migration with a test.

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
