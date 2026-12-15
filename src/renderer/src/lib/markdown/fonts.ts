/**
 * The fonts a block's picture needs, as `data:` URLs. A picture made of an SVG cannot load files,
 * so the export writes these into its own `@font-face` rules. Loaded on demand.
 */

const katexFonts = import.meta.glob('../../../../../node_modules/katex/dist/fonts/*.woff2', {
  query: '?inline',
  import: 'default',
}) as Record<string, () => Promise<string>>

const appFonts = import.meta.glob(
  [
    '../../../../../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-{400,600}-{normal,italic}.woff2',
    '../../../../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-{400,700}-normal.woff2',
  ],
  { query: '?inline', import: 'default' },
) as Record<string, () => Promise<string>>

const KATEX: Record<string, { family: string; weight: number; style: string }> = {
  'KaTeX_AMS-Regular': { family: 'KaTeX_AMS', weight: 400, style: 'normal' },
  'KaTeX_Caligraphic-Bold': { family: 'KaTeX_Caligraphic', weight: 700, style: 'normal' },
  'KaTeX_Caligraphic-Regular': { family: 'KaTeX_Caligraphic', weight: 400, style: 'normal' },
  'KaTeX_Fraktur-Bold': { family: 'KaTeX_Fraktur', weight: 700, style: 'normal' },
  'KaTeX_Fraktur-Regular': { family: 'KaTeX_Fraktur', weight: 400, style: 'normal' },
  'KaTeX_Main-BoldItalic': { family: 'KaTeX_Main', weight: 700, style: 'italic' },
  'KaTeX_Main-Bold': { family: 'KaTeX_Main', weight: 700, style: 'normal' },
  'KaTeX_Main-Italic': { family: 'KaTeX_Main', weight: 400, style: 'italic' },
  'KaTeX_Main-Regular': { family: 'KaTeX_Main', weight: 400, style: 'normal' },
  'KaTeX_Math-BoldItalic': { family: 'KaTeX_Math', weight: 700, style: 'italic' },
  'KaTeX_Math-Italic': { family: 'KaTeX_Math', weight: 400, style: 'italic' },
  'KaTeX_SansSerif-Bold': { family: 'KaTeX_SansSerif', weight: 700, style: 'normal' },
  'KaTeX_SansSerif-Italic': { family: 'KaTeX_SansSerif', weight: 400, style: 'italic' },
  'KaTeX_SansSerif-Regular': { family: 'KaTeX_SansSerif', weight: 400, style: 'normal' },
  'KaTeX_Script-Regular': { family: 'KaTeX_Script', weight: 400, style: 'normal' },
  'KaTeX_Size1-Regular': { family: 'KaTeX_Size1', weight: 400, style: 'normal' },
  'KaTeX_Size2-Regular': { family: 'KaTeX_Size2', weight: 400, style: 'normal' },
  'KaTeX_Size3-Regular': { family: 'KaTeX_Size3', weight: 400, style: 'normal' },
  'KaTeX_Size4-Regular': { family: 'KaTeX_Size4', weight: 400, style: 'normal' },
  'KaTeX_Typewriter-Regular': { family: 'KaTeX_Typewriter', weight: 400, style: 'normal' },
}

const rule = (family: string, weight: number, style: string, url: string): string =>
  `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};src:url(${url}) format('woff2')}`

let cached: Promise<string> | null = null

/** `@font-face` rules for KaTeX and the app's own fonts, with the font files inlined. */
export function inlineFontFaces(): Promise<string> {
  cached ??= (async () => {
    const rules: string[] = []
    for (const [path, load] of Object.entries(katexFonts)) {
      const meta = KATEX[path.split('/').pop()!.replace('.woff2', '')]
      if (meta) rules.push(rule(meta.family, meta.weight, meta.style, await load()))
    }
    for (const [path, load] of Object.entries(appFonts)) {
      const name = path.split('/').pop()!
      const [, weight, style] = /latin-(\d+)-(normal|italic)\.woff2$/.exec(name)!
      const family = name.startsWith('jetbrains') ? 'JetBrains Mono' : 'IBM Plex Sans'
      rules.push(rule(family, Number(weight), style!, await load()))
    }
    return rules.join('\n')
  })()
  return cached
}
