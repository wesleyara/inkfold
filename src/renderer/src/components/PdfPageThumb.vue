<script setup lang="ts">
/** One selectable page of a PDF in the import dialog; the page is drawn when it scrolls into view. */
import { Check } from 'lucide-vue-next'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { renderPageToCanvas } from '@/lib/pdf'

const props = defineProps<{
  doc: PDFDocumentProxy
  /** 1-based page number. */
  page: number
  selected: boolean
}>()
defineEmits<{ toggle: [event: MouseEvent] }>()

const { t } = useI18n()
const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const drawn = ref(false)
let observer: IntersectionObserver | null = null

async function draw(): Promise<void> {
  if (drawn.value || !canvas.value) return
  drawn.value = true
  try {
    await renderPageToCanvas(props.doc, props.page, canvas.value, 120)
  } catch (error) {
    // The page stays blank and selectable: a page pdf.js cannot draw is still importable.
    console.warn(`Could not draw page ${props.page}`, error)
  }
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !root.value) return void draw()
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      observer?.disconnect()
      void draw()
    }
  })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <button
    ref="root"
    type="button"
    class="thumb"
    :class="{ 'thumb--selected': selected }"
    :aria-pressed="selected"
    :aria-label="t('import.page', { number: page })"
    @click="$emit('toggle', $event)"
  >
    <canvas ref="canvas" class="thumb__canvas" aria-hidden="true" />
    <span class="thumb__number">{{ page }}</span>
    <span v-if="selected" class="thumb__check" aria-hidden="true"><Check /></span>
  </button>
</template>

<style scoped>
.thumb {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  min-height: 8rem;
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  cursor: pointer;
}

.thumb:hover {
  border-color: var(--color-border-strong);
}

.thumb--selected {
  border-color: var(--color-accent);
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.thumb__canvas {
  width: 100%;
  height: auto;
  min-height: 5rem;
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-sm);
}

.thumb__check {
  position: absolute;
  top: var(--space-1);
  right: var(--space-1);
  display: inline-flex;
  padding: 2px;
  border-radius: 999px;
  background: var(--color-accent);
  color: var(--color-accent-fg);
}

.thumb__check :deep(.lucide) {
  width: var(--icon-sm);
  height: var(--icon-sm);
}
</style>
