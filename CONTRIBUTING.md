# Contributing to Inkfold

Thanks for helping out. This page covers the workflow; setup details are in
[docs/development.md](docs/development.md).

## Git flow

- `main` holds releases only. `develop` is the integration branch.
- Create every feature or fix branch **from `develop`**: `feat/<slug>` or `fix/<slug>`.
- Open a pull request back to `develop`. It is merged with a merge commit.
- Releases are cut from `develop` and merged into `main` (see [docs/release.md](docs/release.md)).

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org). Allowed types: `feat`,
`fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `build`, `ci`. The subject is in English, in the
imperative mood, and the whole header is at most 72 characters:

```
feat: add page thumbnails panel
fix: keep pen pressure when zooming
```

Git hooks (husky) enforce this: `commit-msg` runs commitlint, and `pre-commit` runs lint-staged
(ESLint with `--fix`, then Prettier, on staged files). Hooks are installed by `pnpm install`.

## Quality bar

- Everything in the repository (code, docs, commits, UI strings) is in **English**. Other languages
  live only in the locale files.
- UI text goes through vue-i18n; never hard-code strings in components. See [docs/i18n.md](docs/i18n.md).
- UI uses the design tokens in `src/renderer/src/styles/tokens.css` and the base components in
  `src/renderer/src/components/ui/`.
- Every feature ships with unit tests (Vitest) and, when it has a UI flow, an end-to-end test
  (Playwright with Electron).

Before opening a pull request, run:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
```

## Pull requests

Fill in the pull request template. Keep the change focused, describe how you verified it, and add a
screenshot for visible UI changes.
