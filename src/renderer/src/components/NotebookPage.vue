<script setup lang="ts">
/**
 * Open notebook screen. For now a shell with the file actions and save status; the page viewer
 * and editing tools land in their own cards.
 */
import { ArrowLeft, Save } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, IconButton } from '@/components/ui'
import { useNotebookStore } from '@/stores/notebook'
import LanguageMenu from './LanguageMenu.vue'

const { t } = useI18n()
const notebook = useNotebookStore()

const title = computed(() => notebook.name ?? t('notebook.untitled'))
const pageCount = computed(() => notebook.board?.pages.length ?? 0)

const STATUS_KEYS = {
  saved: 'notebook.statusSaved',
  dirty: 'notebook.statusDirty',
  saving: 'notebook.statusSaving',
  error: 'notebook.statusError',
} as const

const saveOptions = (): { defaultName: string } => ({
  defaultName: t('notebook.defaultFileName'),
})
</script>

<template>
  <div class="notebook">
    <header class="notebook__bar">
      <IconButton :label="t('notebook.close')" @click="notebook.close(saveOptions())">
        <ArrowLeft />
      </IconButton>
      <h1 class="notebook__title">{{ title }}</h1>
      <span
        class="notebook__status"
        :class="`notebook__status--${notebook.saveState}`"
        role="status"
        data-testid="save-status"
      >
        {{ t(STATUS_KEYS[notebook.saveState]) }}
      </span>
      <div class="notebook__actions">
        <Button
          size="sm"
          :loading="notebook.saveState === 'saving'"
          @click="notebook.save(saveOptions())"
        >
          <template #icon><Save aria-hidden="true" /></template>
          {{ t('notebook.save') }}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          @click="notebook.save({ ...saveOptions(), saveAs: true })"
        >
          {{ t('notebook.saveAs') }}
        </Button>
        <LanguageMenu />
      </div>
    </header>

    <p v-if="notebook.saveError" class="notebook__error" role="alert">
      {{ t('errors.saveFailed', { message: notebook.saveError }) }}
    </p>

    <main class="notebook__canvas">
      <p class="notebook__count" data-testid="page-count">
        {{ t('notebook.pageCount', pageCount) }}
      </p>
      <p v-if="pageCount === 0" class="notebook__empty">{{ t('notebook.noPages') }}</p>
    </main>
  </div>
</template>

<style scoped>
.notebook {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.notebook__bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 2.75rem;
  padding: 0 var(--space-3);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.notebook__title {
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notebook__status {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
}

.notebook__status--error {
  color: var(--color-error);
}

.notebook__actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin-left: auto;
}

.notebook__error {
  padding: var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--color-error);
  color: var(--color-error);
  font-size: var(--text-base);
}

.notebook__canvas {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  background: var(--color-canvas);
  color: var(--color-text-muted);
}

.notebook__count {
  color: var(--color-text);
  font-size: var(--text-lg);
}
</style>
