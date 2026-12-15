<script setup lang="ts">
/**
 * The text box being typed, as a field laid over the page at the box's place, size and font, so
 * it can be typed into in place. It only shows on the page the draft belongs to; the committed
 * text is drawn by `PageCanvas` once the box is left (blur, Escape or another tool).
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FONT_STACKS, LINE_HEIGHT } from '@shared/text'
import type { NotebookPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fromPagePoint, rotatedSize } from '@/lib/page-canvas'
import { useTextEditStore } from '@/stores/textEdit'

const props = defineProps<{
  page: NotebookPage
  /** Unrotated size in points. */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
}>()

const { t } = useI18n()
const edit = useTextEditStore()
const field = ref<HTMLTextAreaElement | null>(null)

const draft = computed(() =>
  edit.draft && edit.draft.page === props.page.id && props.size ? edit.draft : null,
)

const style = computed(() => {
  const d = draft.value
  if (!d || !props.size) return {}
  const scale = props.width / rotatedSize(props.size, props.page.rotation)[0]
  const [left, top] = fromPagePoint(
    [d.x, d.y],
    props.size,
    props.page.rotation,
    props.width,
    props.height,
  )
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${d.width * scale}px`,
    fontFamily: FONT_STACKS[d.font],
    fontSize: `${d.size * scale}px`,
    lineHeight: String(LINE_HEIGHT),
    color: d.color,
    transform: `rotate(${props.page.rotation}deg)`,
  }
})

watch(
  () => draft.value !== null,
  async (editing) => {
    if (!editing) return
    await nextTick()
    const el = field.value
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  },
  { immediate: true },
)

function onInput(event: Event): void {
  edit.update({ text: (event.target as HTMLTextAreaElement).value })
}

/** Typing stays in the box: the viewer's keys (Space, arrows, Home) and the page shortcuts do not act. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    edit.commit()
    return
  }
  // Mod+S, Mod+Z and the like still reach the app.
  if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
}
</script>

<template>
  <textarea
    v-if="draft"
    ref="field"
    class="text-editor"
    :style="style"
    :value="draft.text"
    :aria-label="t('ink.textEditor')"
    spellcheck="false"
    rows="1"
    data-testid="text-editor"
    @input="onInput"
    @keydown="onKeydown"
    @blur="edit.commit()"
    @pointerdown.stop
    @wheel.stop
  />
</template>

<style scoped>
.text-editor {
  position: absolute;
  box-sizing: content-box;
  min-height: 1lh;
  margin: 0;
  padding: 0;
  border: 0;
  outline: 1px dashed var(--color-accent);
  outline-offset: 2px;
  background: transparent;
  resize: none;
  overflow: hidden;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  transform-origin: 0 0;
  field-sizing: content;
}
</style>
