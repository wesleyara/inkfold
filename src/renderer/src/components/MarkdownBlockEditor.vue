<script setup lang="ts">
/**
 * The Markdown block being typed, as an editor laid over the page at the block's place and size.
 * It only shows on the page the draft belongs to; the committed block is drawn by `MarkdownBlocks`
 * once the editor is left (Escape, a click elsewhere or another tool).
 */
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AppLocale } from '@shared/locales'
import type { NotebookPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { fromPagePoint, rotatedSize } from '@/lib/page-canvas'
import { EDITOR_LANGUAGES, setupMarkdown } from '@/lib/markdown/setup'
import { useMarkdownEditStore } from '@/stores/markdownEdit'

const props = defineProps<{
  page: NotebookPage
  /** Unrotated size in points. */
  size: PageSize | null
  /** CSS size of the page box. */
  width: number
  height: number
}>()

const { t, locale } = useI18n()
const edit = useMarkdownEditStore()
const root = ref<HTMLElement | null>(null)

const Editor = defineAsyncComponent(async () => {
  await setupMarkdown()
  return (await import('md-editor-v3')).MdEditor
})

const language = computed(() => EDITOR_LANGUAGES[locale.value as AppLocale] ?? 'en-US')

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
    // Small blocks still get room to type in.
    width: `${Math.max(d.width * scale, 220)}px`,
    height: `${Math.max(d.height * scale, 120)}px`,
    transform: `rotate(${props.page.rotation}deg)`,
  }
})

watch(
  () => draft.value !== null,
  async (editing) => {
    if (!editing) return
    await nextTick()
    root.value?.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true })
  },
  { immediate: true },
)

/** Typing stays in the editor: the viewer's keys (Space, arrows, Home) and page shortcuts do not act. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    edit.commit()
    return
  }
  // Mod+S, Mod+Z and the like still reach the app.
  if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
}

/** Focus left the editor for something outside it: that is the end of editing. */
function onFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget as Node | null
  if (next && root.value?.contains(next)) return
  edit.commit()
}
</script>

<template>
  <div
    v-if="draft"
    ref="root"
    class="md-block md-block-editor"
    :style="style"
    :aria-label="t('ink.markdownEditor')"
    role="group"
    data-testid="markdown-editor"
    @keydown="onKeydown"
    @focusout="onFocusOut"
    @pointerdown.stop
    @wheel.stop
  >
    <Editor
      :editor-id="`edit-${draft.id ?? 'new'}`"
      :model-value="draft.markdown"
      :language="language"
      theme="light"
      preview-theme="default"
      :preview="false"
      :html-preview="false"
      :toolbars="[]"
      :footers="[]"
      :no-upload-img="true"
      :no-echarts="true"
      :no-prettier="true"
      :auto-focus="true"
      :placeholder="t('ink.markdownPlaceholder')"
      @update:model-value="edit.update({ markdown: $event })"
    />
  </div>
</template>

<style scoped>
.md-block-editor {
  position: absolute;
  z-index: 3;
  transform-origin: top left;
  overflow: hidden;
  background: var(--color-paper);
  border: 1.5px solid var(--color-accent);
  border-radius: var(--radius);
  box-shadow: var(--shadow-md);
}

.md-block-editor :deep(.md-editor) {
  height: 100%;
}
</style>
