---
name: i18n-keys
description: Use whenever adding, renaming or removing user-visible text in Inkfold (labels, tooltips, errors, dialogs). English is the source; all 7 locales must stay in sync.
---

# i18n keys

Locales: `en` (source and fallback), `pt-BR`, `es`, `it`, `fr`, `de`, `zh-CN`, in
`src/renderer/src/locales/<code>.json`.

1. Add the key to `en.json` first, grouped by area (`app`, `common`, `home`, `settings`, or a new
   feature area). Keys are camelCase, nested one level by area: `home.newNotebook`.
2. Add the **same key to all six other files**, translated, with identical `{placeholders}`.
3. Use `t('area.key')` (or `t('area.key', { name })`) in components; never hard-code text, not even
   `aria-label` or `title`. Use `common.*` for generic words (cancel, save...).
4. Plurals use vue-i18n pipe syntax; keep every form in all locales.
5. Run `pnpm test`: `src/renderer/src/i18n/i18n.test.ts` fails on missing or unknown keys, empty messages
   and lost placeholders.

Adding a new language also means updating `src/shared/locales.ts` and `docs/i18n.md`. zh-CN uses
the system font fallback (IBM Plex Sans has no CJK glyphs).
