<script setup lang="ts">
/** Confirms opening an address found in a PDF. Open while `url` is set. */
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Dialog } from '@/components/ui'

const props = defineProps<{ url: string | null }>()
defineEmits<{ close: []; open: [] }>()

const { t } = useI18n()

/** Kept while the dialog fades out. */
const shown = ref('')
watch(
  () => props.url,
  (url) => url && (shown.value = url),
  { immediate: true },
)
</script>

<template>
  <Dialog
    size="sm"
    :open="url !== null"
    :title="t('links.openTitle')"
    :description="t('links.openDescription')"
    :close-label="t('common.close')"
    @update:open="(value) => value || $emit('close')"
  >
    <p class="url" data-testid="external-url">{{ shown }}</p>
    <template #footer>
      <Button @click="$emit('close')">{{ t('common.cancel') }}</Button>
      <Button variant="primary" @click="$emit('open')">{{ t('links.open') }}</Button>
    </template>
  </Dialog>
</template>

<style scoped>
.url {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
</style>
