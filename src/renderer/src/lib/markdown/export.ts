/** What the PDF export asks of the renderer to draw Markdown blocks. */

import type { AppContext } from 'vue'
import type { MarkdownRenderer } from '@shared/markdown-export'
import { extractFormulas, isOnlyFormulas, texToVector } from '../math-svg'

export function markdownRenderer(appContext: AppContext): MarkdownRenderer {
  return {
    async formulas(block) {
      // Anything but formulas (prose, code) would be lost: the picture carries all of it.
      if (!isOnlyFormulas(block.markdown)) return []
      try {
        return await Promise.all(
          extractFormulas(block.markdown).map((f) => texToVector(f.tex, f.display)),
        )
      } catch (error) {
        // Invalid LaTeX: the block goes out as the picture of what the page shows.
        console.warn('Could not draw a formula as vectors', error)
        return []
      }
    },
    async image(block) {
      try {
        const { renderBlockPng } = await import('./raster')
        return await renderBlockPng(block, appContext)
      } catch (error) {
        console.warn('Could not draw a Markdown block', error)
        return null
      }
    },
  }
}
