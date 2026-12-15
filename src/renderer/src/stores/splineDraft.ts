/**
 * The polygon or curve being placed anchor by anchor. It spans many pointer gestures, so it lives
 * here, outside the page component. Committed (as a shape) with Enter, a double click or a click on
 * the first anchor; cancelled with Escape.
 */

import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import type { ShapePoint } from '@shared/notebook'
import { useInkStore } from './ink'
import { useNotebookStore } from './notebook'

export interface SplineDraft {
  page: string
  smooth: boolean
  color: string
  width: number
  points: ShapePoint[]
}

const round = (value: number): number => Number(value.toFixed(2))

export const useSplineDraftStore = defineStore('splineDraft', () => {
  const notebook = useNotebookStore()
  const ink = useInkStore()
  const draft = shallowRef<SplineDraft | null>(null)

  function start(page: string, at: readonly [number, number]): void {
    draft.value = {
      page,
      smooth: ink.shape === 'curve',
      color: ink.shapeStyle.color,
      width: ink.shapeStyle.width,
      points: [[round(at[0]), round(at[1])]],
    }
  }

  function set(points: ShapePoint[]): void {
    if (draft.value) draft.value = { ...draft.value, points }
  }

  function add(at: readonly [number, number]): void {
    if (draft.value) set([...draft.value.points, [round(at[0]), round(at[1])]])
  }

  /** Puts the last anchor somewhere else (dragging it, or the arrow keys). */
  function moveLast(at: readonly [number, number]): void {
    if (draft.value) set([...draft.value.points.slice(0, -1), [round(at[0]), round(at[1])]])
  }

  /** Drops the last anchor; the draft ends with the first one. */
  function removeLast(): void {
    if (!draft.value) return
    if (draft.value.points.length <= 1) cancel()
    else set(draft.value.points.slice(0, -1))
  }

  /** Saves the shape, if it has anchors enough. `closed` joins the last anchor to the first. */
  function commit(closed = false): void {
    const done = draft.value
    draft.value = null
    if (!done || done.points.length < 2) return
    notebook.addStrokes('Draw shape', [
      {
        id: crypto.randomUUID(),
        type: 'shape',
        page: done.page,
        shape: done.smooth ? 'curve' : 'polygon',
        color: done.color,
        width: done.width,
        points: done.points,
        ...(closed && done.points.length >= 3 ? { closed: true } : {}),
      },
    ])
  }

  function cancel(): void {
    draft.value = null
  }

  // Picking another tool or kind of shape finishes what was placed.
  watch(
    () => [ink.tool, ink.shape] as const,
    () => commit(),
    { flush: 'sync' },
  )
  watch(
    () => notebook.id,
    () => cancel(),
    { flush: 'sync' },
  )

  return { draft, start, add, moveLast, removeLast, commit, cancel }
})
