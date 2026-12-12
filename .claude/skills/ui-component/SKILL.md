---
name: ui-component
description: Use when creating or changing a Vue component, style, dialog, menu, toolbar or any UI in Inkfold. Covers reka-ui based base components, design tokens, states and accessibility checklist.
---

# UI components

## Where things go

- Base primitives: `src/renderer/src/components/ui/` (export from `ui/index.ts`, show in
  `dev/CatalogPage.vue`, cover in `ui/ui.test.ts`). Feature components: `components/`.
- Reuse existing ones first: Button, IconButton, Input, Dialog, DropdownMenu, ContextMenu, Tabs,
  Toggle, Slider, Toolbar, Tooltip, Kbd, ColorSwatch.

## Building one

- `<script setup lang="ts">`, typed `defineProps` with `withDefaults`, scoped CSS.
- Wrap **reka-ui** primitives for behavior (focus, keyboard, ARIA); do not reimplement them.
- Style only with semantic tokens from `styles/tokens.css` (`--color-*`, `--space-*`, `--text-*`,
  `--radius`, `--control-*`, `--duration-*`). No raw hex values, no `--gray-*`/`--cobalt-*`.
- Icons from `lucide-vue-next`, sized via `--icon-*`. Text from i18n (see `i18n-keys`).
- Both themes must work (`.dark` on `<html>`); check them in `#/catalog`.

## Checklist

- [ ] States: default, hover, active, focus-visible, disabled, loading (and error/empty if relevant)
- [ ] Keyboard: reachable with Tab, operable with Enter/Space/Arrows, visible focus ring
- [ ] Accessible name for icon-only controls (`IconButton` requires `label`); correct roles, `aria-*`
- [ ] Contrast meets WCAG AA in light and dark (extend `tokens.test.ts` for new token pairs)
- [ ] Touch/pen friendly hit targets (`--control-*`)
- [ ] Unit test (`@vue/test-utils`) and catalog entry
