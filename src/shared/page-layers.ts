/**
 * Page layers: which layer each object is on, what is shown and what can be edited. Pure, so the
 * viewer, the thumbnails and the export agree on what a page looks like.
 *
 * Not to be confused with `layers.ts`, the stacking order of objects of the same kind.
 */

import {
  DEFAULT_LAYER_ID,
  type NotebookObject,
  type NotebookPage,
  type PageLayer,
} from './notebook'

const DEFAULT_LAYERS: readonly PageLayer[] = [{ id: DEFAULT_LAYER_ID }]

/** A page's layers, bottom to top. */
export function pageLayers(page: NotebookPage): readonly PageLayer[] {
  return page.layers?.length ? page.layers : DEFAULT_LAYERS
}

/** Index, from the bottom, of the layer `object` is on. An unknown one counts as the bottom. */
export function layerIndex(layers: readonly PageLayer[], object: NotebookObject): number {
  const index = layers.findIndex((l) => l.id === (object.layer ?? DEFAULT_LAYER_ID))
  return index < 0 ? 0 : index
}

export function isOnLayer(page: NotebookPage, object: NotebookObject, layer: string): boolean {
  const layers = pageLayers(page)
  return layers[layerIndex(layers, object)]!.id === layer
}

/**
 * The objects of `page` to show, in drawing order: those of lower layers first, keeping the list
 * order within a layer. `includeHidden` keeps the hidden layers too. The same list when it
 * already is that.
 */
export function shownObjects<T extends NotebookObject>(
  page: NotebookPage,
  objects: readonly T[],
  includeHidden = false,
): readonly T[] {
  if (!page.layers) return objects
  const layers = pageLayers(page)
  const ranked = objects
    .map((object) => ({ object, rank: layerIndex(layers, object) }))
    .filter(({ rank }) => includeHidden || !layers[rank]!.hidden)
    .sort((a, b) => a.rank - b.rank)
  const result = ranked.map(({ object }) => object)
  const same = result.length === objects.length && result.every((o, i) => o === objects[i])
  return same ? objects : result
}

/** A layer id not used by `layers`. */
export function nextLayerId(layers: readonly PageLayer[]): string {
  let n = layers.length + 1
  while (layers.some((l) => l.id === `layer-${n}`)) n += 1
  return `layer-${n}`
}

/**
 * The number a layer without a name shows ("Layer 3"). It comes from its id, so it does not
 * change when layers are reordered.
 */
export function layerNumber(layer: PageLayer): number {
  return Number(/(\d+)$/.exec(layer.id)?.[1] ?? 1)
}
