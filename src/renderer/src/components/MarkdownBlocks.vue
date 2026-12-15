<script setup lang="ts">
/**
 * The Markdown blocks of one page, drawn as DOM between the page bitmap and the ink canvases, so
 * ink written over a block shows on top of it. They never take pointer events: the drawing
 * surface above decides what a press means (draw, select, edit).
 */
import { computed } from 'vue'
import type { MarkdownObject, NotebookPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fromPagePoint, rotatedSize } from '@/lib/page-canvas'
import MarkdownPreview from './MarkdownPreview.vue'

const props = defineProps<{
  page: NotebookPage
  blocks: readonly MarkdownObject[]
  /** Unrotated size in points. */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
  /** The block being typed is drawn by its editor, not twice. */
  hiding?: string | null
}>()

/** CSS pixels per point at the page's current zoom. */
const scale = computed(() =>
  props.size ? props.width / rotatedSize(props.size, props.page.rotation)[0] : 1,
)

const boxes = computed(() => {
  const size = props.size
  if (!size) return []
  return props.blocks
    .filter((block) => block.id !== props.hiding && block.markdown.trim() !== '')
    .map((block) => {
      const [left, top] = fromPagePoint(
        [block.x, block.y],
        size,
        props.page.rotation,
        props.width,
        props.height,
      )
      return {
        block,
        style: {
          left: `${left}px`,
          top: `${top}px`,
          width: `${block.width * scale.value}px`,
          height: `${block.height * scale.value}px`,
          fontSize: `${block.fontSize * scale.value}px`,
          transform: `rotate(${props.page.rotation}deg)`,
        },
      }
    })
})
</script>

<template>
  <div class="md-blocks" aria-hidden="true">
    <div
      v-for="box in boxes"
      :key="box.block.id"
      class="md-block"
      :class="[`md-block--${box.block.kind}`, { 'md-block--plain': box.block.border === false }]"
      :style="box.style"
      :data-testid="`markdown-block-${box.block.kind}`"
    >
      <MarkdownPreview :id="box.block.id" :markdown="box.block.markdown" />
    </div>
  </div>
</template>

<style scoped>
.md-blocks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
</style>
