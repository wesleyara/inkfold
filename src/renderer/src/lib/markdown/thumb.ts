/** The app-wide cache of block pictures for thumbnails (see `block-bitmaps.ts`). */

import type { AppContext } from 'vue'
import type { MarkdownObject } from '@shared/notebook'
import { BLOCK_THUMB_SCALE, BlockBitmaps } from './block-bitmaps'

let context: AppContext | null = null
let shared: BlockBitmaps | null = null

/** The shared cache; `appContext` is the app's, so the preview finds i18n. */
export function blockBitmaps(appContext: AppContext): BlockBitmaps {
  context = appContext
  shared ??= new BlockBitmaps(async (block: MarkdownObject) => {
    const { renderBlockCanvas } = await import('./raster')
    return renderBlockCanvas(block, context!, { scale: BLOCK_THUMB_SCALE, idPrefix: 'thumb' })
  })
  return shared
}
