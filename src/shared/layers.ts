/**
 * Stacking order of objects: the order of `board.objects` is the order they are drawn in, the last
 * on top. Pure, so the store and the tests share it.
 *
 * Each kind of object has its own layer on the page (Markdown blocks under crops under ink under
 * shapes and text), so an object moves among the objects of its own kind.
 */

import { DEFAULT_LAYER_ID, type NotebookObject } from './notebook'

export type LayerMove = 'forward' | 'backward' | 'front' | 'back'

/** The kind of an object, within its page layer: what it can trade places with. */
const layerOf = (object: NotebookObject): string => {
  const kind = object.type === 'shape' || object.type === 'text' ? 'marks' : object.type
  return `${object.layer ?? DEFAULT_LAYER_ID}|${kind}`
}

/**
 * `objects` with the ones in `ids` moved up or down among the objects of their page and layer:
 * one step (`forward`, `backward`) or to the end (`front`, `back`). The same list when nothing moves.
 */
export function reorderObjects<T extends NotebookObject>(
  objects: readonly T[],
  ids: ReadonlySet<string>,
  move: LayerMove,
): T[] {
  const result = [...objects]
  const groups = new Set<string>()
  for (const object of objects) {
    if (ids.has(object.id)) groups.add(`${object.page}|${layerOf(object)}`)
  }
  for (const group of groups) {
    const slots = result.flatMap((o, i) => (`${o.page}|${layerOf(o)}` === group ? [i] : []))
    const list = slots.map((i) => result[i]!)
    const picked = (o: T): boolean => ids.has(o.id)
    let next: T[]
    if (move === 'front') next = [...list.filter((o) => !picked(o)), ...list.filter(picked)]
    else if (move === 'back') next = [...list.filter(picked), ...list.filter((o) => !picked(o))]
    else {
      next = [...list]
      const indices = next.map((_, i) => i)
      const order = move === 'forward' ? indices.reverse() : indices
      const step = move === 'forward' ? 1 : -1
      for (const i of order) {
        const j = i + step
        if (!picked(next[i]!) || j < 0 || j >= next.length || picked(next[j]!)) continue
        ;[next[i], next[j]] = [next[j]!, next[i]!]
      }
    }
    slots.forEach((slot, k) => (result[slot] = next[k]!))
  }
  return result.every((o, i) => o === objects[i]) ? (objects as T[]) : result
}
