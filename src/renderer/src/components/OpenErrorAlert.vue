<script setup lang="ts">
/** Friendly message for a notebook that could not be opened. */
import { CircleAlert } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NotebookErrorCode } from '@shared/notebook'
import { Button } from '@/components/ui'
import type { OpenError } from '@/stores/notebook'

const props = defineProps<{ error: OpenError }>()
defineEmits<{ dismiss: []; remove: [path: string] }>()

const { t } = useI18n()

const MESSAGE_KEYS: Record<NotebookErrorCode, string> = {
  'not-found': 'errors.notFound',
  unreadable: 'errors.unreadable',
  corrupt: 'errors.corrupt',
  'newer-version': 'errors.newerVersion',
}

const message = computed(() => t(MESSAGE_KEYS[props.error.code]))
</script>

<template>
  <div class="alert" role="alert">
    <CircleAlert class="alert__icon" aria-hidden="true" />
    <div class="alert__body">
      <p class="alert__title">{{ t('errors.openTitle') }}</p>
      <p>{{ message }}</p>
      <p class="alert__path">{{ error.path }}</p>
    </div>
    <div class="alert__actions">
      <Button v-if="error.code === 'not-found'" size="sm" @click="$emit('remove', error.path)">
        {{ t('home.removeFromList') }}
      </Button>
      <Button size="sm" variant="ghost" @click="$emit('dismiss')">{{ t('common.dismiss') }}</Button>
    </div>
  </div>
</template>

<style scoped>
.alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-error);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  font-size: var(--text-base);
}

.alert__icon {
  flex: none;
  width: var(--icon-lg);
  height: var(--icon-lg);
  margin-top: var(--space-0-5);
  color: var(--color-error);
}

.alert__body {
  flex: 1;
  min-width: 0;
}

.alert__title {
  font-weight: var(--weight-semibold);
}

.alert__path {
  margin-top: var(--space-1);
  overflow: hidden;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.alert__actions {
  display: flex;
  flex: none;
  gap: var(--space-2);
}
</style>
