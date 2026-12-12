<script setup lang="ts">
/** Small drawing of a page template, made with the same code as the page itself. */
import { onMounted, ref, watch } from 'vue'
import { PAGE_PRESETS, type PageSize } from '@shared/page-template'
import { drawPageTemplate } from '@/lib/page-template-canvas'

const props = withDefaults(
  defineProps<{
    template: string
    background: string
    spacing: number
    /** Page size in points; A4 when omitted. */
    size?: PageSize
    /** Width in CSS pixels. */
    width?: number
  }>(),
  { size: () => [...PAGE_PRESETS.a4], width: 96 },
)

const PIXEL_RATIO = 2
const canvas = ref<HTMLCanvasElement | null>(null)

function draw(): void {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  const [w, h] = props.size
  el.width = props.width * PIXEL_RATIO
  el.height = Math.round((el.width * h) / w)
  // The preview is much smaller than the page: scale the spacing with it so it stays readable.
  drawPageTemplate(ctx, props.size, el.width / w, props.template, props.background, props.spacing)
}

onMounted(draw)
watch(() => [props.template, props.background, props.spacing, props.size, props.width], draw)
</script>

<template>
  <canvas
    ref="canvas"
    class="preview"
    :style="{ width: `${width}px` }"
    :data-template="template"
    aria-hidden="true"
  />
</template>

<style scoped>
.preview {
  display: block;
  height: auto;
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-sm);
}
</style>
