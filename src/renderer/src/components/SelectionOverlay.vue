<script setup lang="ts">
/**
 * The box around the lasso selection of one page, with its resize handles. Only a picture: the
 * drawing surface under it (`InkLayer`) takes the pointer.
 */
import { computed } from 'vue'
import { FRAME_MARGIN, HANDLES, handleDirection, inflate, objectsBounds } from '@shared/lasso'
import type {
  PlacedObject,
  MarkdownObject,
  MarkObject,
  NotebookPage,
  StrokeObject,
} from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fromPagePoint } from '@/lib/page-canvas'
import { useSelectionStore } from '@/stores/selection'

const props = defineProps<{
  page: NotebookPage
  /** The page's strokes as shown, so the box follows them while they are dragged. */
  strokes: readonly StrokeObject[]
  /** The page's shapes and text boxes as shown. */
  marks: readonly MarkObject[]
  /** The page's cropped regions as shown. */
  crops: readonly PlacedObject[]
  /** The page's Markdown blocks as shown. */
  blocks: readonly MarkdownObject[]
  /** Unrotated size in points. */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
}>()

const selection = useSelectionStore()

const box = computed(() => {
  if (!props.size || selection.pageId !== props.page.id) return null
  const bounds = objectsBounds(
    [...props.strokes, ...props.marks, ...props.crops, ...props.blocks].filter((s) =>
      selection.ids.has(s.id),
    ),
  )
  if (!bounds) return null
  const corner = (x: number, y: number): [number, number] =>
    fromPagePoint([x, y], props.size!, props.page.rotation, props.width, props.height)
  const [ax, ay] = corner(bounds.x, bounds.y)
  const [bx, by] = corner(bounds.x + bounds.width, bounds.y + bounds.height)
  const frame = inflate(
    {
      x: Math.min(ax, bx),
      y: Math.min(ay, by),
      width: Math.abs(bx - ax),
      height: Math.abs(by - ay),
    },
    FRAME_MARGIN,
  )
  return {
    left: `${frame.x}px`,
    top: `${frame.y}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
  }
})

/** The eight handles look the same however the page is turned. */
const handles = HANDLES.map((id) => {
  const [x, y] = handleDirection(id)
  return { id, style: { left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%` } }
})
</script>

<template>
  <div v-if="box" class="selection" :style="box" data-testid="selection-box" aria-hidden="true">
    <span
      v-for="handle in handles"
      :key="handle.id"
      class="selection__handle"
      :style="handle.style"
    />
  </div>
</template>

<style scoped>
.selection {
  position: absolute;
  border: 1px dashed var(--color-accent);
  pointer-events: none;
}

.selection__handle {
  position: absolute;
  width: var(--space-2);
  height: var(--space-2);
  border: 1px solid var(--color-accent);
  border-radius: 50%;
  background: var(--color-bg-elevated);
  transform: translate(-50%, -50%);
}
</style>
