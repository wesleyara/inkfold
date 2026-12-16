/** Reads the link annotations of a PDF page with pdf.js and places them on the page. */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PageLink } from '@shared/links'
import type { PageRotation } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fromPagePoint, rotatedSize } from './page-canvas'
import { destinationPage } from './pdf-outline'

interface LinkAnnotation {
  subtype?: string
  rect: number[]
  url?: string
  /** The URL as written, also when pdf.js would not follow it. */
  unsafeUrl?: string
  dest?: string | unknown[] | null
}

/** The links of a page (1-based). Named actions and scripts are not links here. */
export async function readLinks(doc: PDFDocumentProxy, pageNumber: number): Promise<PageLink[]> {
  const page = await doc.getPage(pageNumber)
  // The page as it is shown: crop box and `/Rotate` applied, like its size.
  const viewport = page.getViewport({ scale: 1 })
  const annotations = (await page.getAnnotations()) as LinkAnnotation[]
  const links = await Promise.all(
    annotations.map(async (annotation): Promise<PageLink | null> => {
      if (annotation.subtype !== 'Link') return null
      const url = annotation.url ?? annotation.unsafeUrl
      if (!url && !annotation.dest) return null
      const [left, bottom, right, top] = annotation.rect as [number, number, number, number]
      const [x0, y0] = viewport.convertToViewportPoint(left, bottom) as number[]
      const [x1, y1] = viewport.convertToViewportPoint(right, top) as number[]
      return {
        rect: [Math.min(x0!, x1!), Math.min(y0!, y1!), Math.abs(x1! - x0!), Math.abs(y1! - y0!)],
        target: url
          ? { kind: 'url', url }
          : {
              kind: 'page',
              sourcePage: await destinationPage(doc, annotation.dest as string | unknown[]),
            },
      }
    }),
  )
  return links.filter((link) => link !== null)
}

/** Where a link falls in the box of a page turned by `rotation`, in percent of the box. */
export function linkBox(
  [x, y, width, height]: PageLink['rect'],
  size: PageSize,
  rotation: PageRotation,
): { left: number; top: number; width: number; height: number } {
  const [boxWidth, boxHeight] = rotatedSize(size, rotation)
  const place = (point: [number, number]): [number, number] =>
    fromPagePoint(point, size, rotation, boxWidth, boxHeight)
  const [ax, ay] = place([x, y])
  const [bx, by] = place([x + width, y + height])
  return {
    left: (Math.min(ax, bx) / boxWidth) * 100,
    top: (Math.min(ay, by) / boxHeight) * 100,
    width: (Math.abs(bx - ax) / boxWidth) * 100,
    height: (Math.abs(by - ay) / boxHeight) * 100,
  }
}
