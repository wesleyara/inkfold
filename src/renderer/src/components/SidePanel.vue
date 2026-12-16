<script setup lang="ts">
/** The column left of the pages: thumbnails and the outline of the imported PDFs, in tabs. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Tabs } from '@/components/ui'
import { useViewerStore, type SidePanelTab } from '@/stores/viewer'
import OutlinePanel from './OutlinePanel.vue'
import ThumbnailStrip from './ThumbnailStrip.vue'

const emit = defineEmits<{ moreBlankOptions: [at: number] }>()

const { t } = useI18n()
const viewer = useViewerStore()

const items = computed<{ value: SidePanelTab; label: string }[]>(() => [
  { value: 'pages', label: t('outline.pagesTab') },
  { value: 'outline', label: t('outline.tab') },
])
</script>

<template>
  <div class="side" :class="{ 'side--wide': viewer.sidePanelTab === 'outline' }">
    <Tabs v-model="viewer.sidePanelTab" :items="items" :label="t('outline.panel')" fill>
      <template #pages>
        <ThumbnailStrip @more-blank-options="emit('moreBlankOptions', $event)" />
      </template>
      <template #outline>
        <OutlinePanel />
      </template>
    </Tabs>
  </div>
</template>

<style scoped>
.side {
  flex: none;
  width: 9.5rem;
  min-height: 0;
  border-right: 1px solid var(--color-border);
  background: var(--color-bg);
}

/* Titles need more room than thumbnails do. */
.side--wide {
  width: 16rem;
}
</style>
