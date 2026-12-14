<script setup lang="ts">
/** Asks what to do with unsaved changes before the notebook or the window is closed. */
import { useI18n } from 'vue-i18n'
import { Button, Dialog } from '@/components/ui'
import { useNotebookStore } from '@/stores/notebook'

defineProps<{ open: boolean; saving: boolean }>()
defineEmits<{ save: []; discard: []; cancel: [] }>()

const { t } = useI18n()
const notebook = useNotebookStore()
</script>

<template>
  <Dialog
    size="sm"
    :open="open"
    :title="t('closePrompt.title')"
    :description="t('closePrompt.description')"
    :close-label="t('common.close')"
    @update:open="(value) => value || $emit('cancel')"
  >
    <p v-if="notebook.saveState === 'error'" class="error" role="alert">
      {{ t('errors.saveFailed', { message: notebook.saveError ?? '' }) }}
    </p>
    <template #footer>
      <Button variant="ghost" :disabled="saving" @click="$emit('discard')">
        {{ t('closePrompt.discard') }}
      </Button>
      <Button :disabled="saving" @click="$emit('cancel')">{{ t('common.cancel') }}</Button>
      <Button variant="primary" :disabled="saving" @click="$emit('save')">
        {{ t('common.save') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.error {
  color: var(--color-error);
}
</style>
