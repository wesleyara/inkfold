<script setup lang="ts">
/** Confirms moving a recent notebook to the system trash. Open while `item` is set. */
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RecentNotebook } from '@shared/ipc'
import { Button, Dialog } from '@/components/ui'
import { useRecentsStore } from '@/stores/recents'

const props = defineProps<{ item: RecentNotebook | null }>()
const emit = defineEmits<{ close: []; trashed: [path: string] }>()

const { t } = useI18n()
const recents = useRecentsStore()

const busy = ref(false)
const error = ref<string | null>(null)
/** Kept while the dialog fades out. */
const name = ref('')

watch(
  () => props.item,
  (item) => {
    if (!item) return
    name.value = item.name
    error.value = null
    busy.value = false
  },
)

async function confirm(): Promise<void> {
  const item = props.item
  if (!item || busy.value) return
  busy.value = true
  const result = await recents.trash(item.path)
  busy.value = false
  if (result.ok) {
    emit('trashed', item.path)
    emit('close')
  } else {
    error.value =
      result.error === 'not-found'
        ? t('errors.notFound')
        : t('recents.trashFailed', { message: result.message ?? '' })
  }
}
</script>

<template>
  <Dialog
    size="sm"
    :open="item !== null"
    :title="t('recents.trashTitle')"
    :description="t('recents.trashDescription', { name })"
    :close-label="t('common.close')"
    @update:open="(value) => value || $emit('close')"
  >
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <Button @click="$emit('close')">{{ t('common.cancel') }}</Button>
      <Button variant="danger" :disabled="busy" @click="confirm">
        {{ t('recents.trashConfirm') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.error {
  color: var(--color-error);
}
</style>
