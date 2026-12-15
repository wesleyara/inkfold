<script setup lang="ts">
/**
 * The rendered Markdown of a block: code with highlighting, KaTeX formulas and mermaid diagrams,
 * all offline. The editor library loads on first use, so a notebook without blocks never pays for
 * it. The text is drawn at the font size the block says; the page's scale comes from `scale`.
 */
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { EDITOR_LANGUAGES, setupMarkdown } from '@/lib/markdown/setup'
import type { AppLocale } from '@shared/locales'

const props = defineProps<{
  /** Unique per block: the library derives the ids of its diagrams from it. */
  id: string
  markdown: string
}>()

const { locale } = useI18n()

const Preview = defineAsyncComponent(async () => {
  await setupMarkdown()
  return (await import('md-editor-v3')).MdPreview
})

const language = computed(() => EDITOR_LANGUAGES[locale.value as AppLocale] ?? 'en-US')
</script>

<template>
  <div class="md-block__preview">
    <Preview
      :editor-id="`preview-${props.id}`"
      :model-value="props.markdown"
      :language="language"
      theme="light"
      preview-theme="default"
      code-theme="atom"
      :no-img-zoom-in="true"
      :no-echarts="true"
      :show-code-row-number="false"
    />
  </div>
</template>

<style scoped>
.md-block__preview {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
</style>
