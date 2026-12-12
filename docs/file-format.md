# The `.inkfold` file format

> **Status:** draft specification. The format is implemented in the F1 milestone; this document
> will be updated alongside the code and is the reference for it.

A notebook is a single self-contained file with the `.inkfold` extension: a ZIP archive.

```
notebook.inkfold
├── board.json              # notebook structure (schema below)
└── sources/
    └── <hash>.pdf          # each imported PDF, copied in, named by content hash
```

Source PDFs are copied into the archive and de-duplicated by hash, so a notebook keeps working when
the original files move or disappear.

## `board.json`

```jsonc
{
  "schemaVersion": 1,
  "sources": [{ "id": "…", "hash": "…", "name": "exam.pdf", "pageCount": 12 }],
  "pages": [
    // a page taken from a source PDF
    { "id": "…", "type": "pdf", "source": "…", "sourcePage": 3, "rotation": 0 },
    // a blank page with a template
    { "id": "…", "type": "blank", "template": "grid", "size": [595.28, 841.89] },
  ],
  "objects": [], // strokes and other objects, referencing a page id
  "tags": [],
  "preferences": {},
}
```

The exact fields of `objects`, `tags` and `preferences` are defined when the features that write
them land.

## Versioning and migrations

`schemaVersion` is an integer. When a notebook is opened, it is validated against its schema and,
if older than the current version, migrated step by step. A newer or corrupt file shows a friendly
error instead of crashing.

## Saving

Saves are atomic: the archive is written to a temporary file next to the target and then renamed
over it, so a crash in the middle of a save never corrupts the previous file. Autosave is debounced.
