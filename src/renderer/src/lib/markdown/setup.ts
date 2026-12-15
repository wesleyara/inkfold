/**
 * One-time configuration of md-editor-v3 for Inkfold. By default the editor downloads mermaid,
 * KaTeX, highlight.js and more from a CDN; here it gets the npm copies, so code, LaTeX and
 * diagrams render offline. Everything is loaded on first use (mermaid alone is several MB), so the
 * start screen and notebooks without blocks pay nothing.
 */

import type { AppLocale } from '@shared/locales'

/** The md-editor language that goes with an app locale (the editor has its own language ids). */
export const EDITOR_LANGUAGES: Record<AppLocale, string> = {
  en: 'en-US',
  'pt-BR': 'pt-BR',
  es: 'es-ES',
  it: 'it-IT',
  fr: 'fr-FR',
  de: 'de-DE',
  'zh-CN': 'zh-CN',
}

/** Fonts of the rendered blocks, from the design tokens. */
export const MARKDOWN_FONT_UI = 'var(--font-ui)'
export const MARKDOWN_FONT_MONO = 'var(--font-mono)'

let ready: Promise<void> | null = null

/** Loads and configures the editor libraries. Safe to call from many components. */
export function setupMarkdown(): Promise<void> {
  ready ??= load()
  return ready
}

async function load(): Promise<void> {
  const [
    { config },
    { default: katex },
    { default: hljs },
    { default: mermaid },
    ptBR,
    esES,
    itIT,
    frFR,
    deDE,
    hljsTheme,
  ] = await Promise.all([
    import('md-editor-v3'),
    import('katex'),
    import('highlight.js'),
    import('mermaid'),
    import('@vavt/cm-extension/dist/locale/pt-BR'),
    import('@vavt/cm-extension/dist/locale/es-ES'),
    import('@vavt/cm-extension/dist/locale/it-IT'),
    import('@vavt/cm-extension/dist/locale/fr-FR'),
    import('@vavt/cm-extension/dist/locale/de-DE'),
    import('highlight.js/styles/github.css?inline'),
    import('md-editor-v3/lib/style.css'),
    import('katex/dist/katex.min.css'),
    import('./markdown.css'),
  ])
  // With a local highlight.js the editor does not load a code theme, so the light one is added here,
  // scoped to blocks (nesting) and in the page, where the export's picture also reads it.
  if (!document.getElementById('md-hljs-theme')) {
    const style = document.createElement('style')
    style.id = 'md-hljs-theme'
    style.textContent = `.md-block {\n${hljsTheme.default}\n}`
    document.head.append(style)
  }
  config({
    mermaidConfig: (base) => ({
      ...base,
      startOnLoad: false,
      theme: base.theme === 'dark' ? 'dark' : 'neutral',
      fontFamily: 'var(--font-ui)',
    }),
    editorConfig: {
      languageUserDefined: {
        'pt-BR': ptBR.default,
        'es-ES': esES.default,
        'it-IT': itIT.default,
        'fr-FR': frFR.default,
        'de-DE': deDE.default,
      },
    },
    editorExtensions: {
      mermaid: { instance: mermaid },
      katex: { instance: katex },
      highlight: { instance: hljs },
      // The image cropper is only used by the toolbar this app does not show; a stub keeps the
      // editor from fetching it.
      cropper: { instance: class CropperStub {} },
    },
  })
}
