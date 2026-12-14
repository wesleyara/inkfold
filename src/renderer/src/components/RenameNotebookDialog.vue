<script setup lang="ts">
/** Renames a recent notebook's file. Open while `item` is set. */
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RecentNotebook } from '@shared/ipc'
import { cleanNotebookName, validateNotebookName } from '@shared/notebook-name'
import { Button, Dialog, Input } from '@/components/ui'
import { useRecentsStore } from '@/stores/recents'

const props = defineProps<{ item: RecentNotebook | null }>()
const emit = defineEmits<{ close: []; renamed: [from: string] }>()

const { t } = useI18n()
const recents = useRecentsStore()

const name = ref('')
const serverError = ref<string | null>(null)
const busy = ref(false)
const form = useTemplateRef<HTMLFormElement>('form')

const invalid = computed(() => validateNotebookName(name.value))
const error = computed(() => {
  if (serverError.value) return serverError.value
  return invalid.value === 'invalid' ? t('recents.nameInvalid') : undefined
})

watch(
  () => props.item,
  (item) => {
    if (!item) return
    name.value = item.name
    serverError.value = null
    busy.value = false
  },
)
watch(name, () => (serverError.value = null))

/** The dialog would focus its close button; the name is what the user came for. */
function focusName(event: Event): void {
  event.preventDefault()
  form.value?.querySelector('input')?.select()
}

async function submit(): Promise<void> {
  const item = props.item
  if (!item || busy.value || invalid.value) return
  if (cleanNotebookName(name.value) === item.name) return emit('close')
  busy.value = true
  const result = await recents.rename(item.path, name.value)
  busy.value = false
  if (result.ok) {
    emit('renamed', item.path)
    emit('close')
  } else if (result.error === 'exists') {
    serverError.value = t('recents.nameExists')
  } else if (result.error === 'not-found') {
    serverError.value = t('errors.notFound')
  } else {
    serverError.value = t('recents.renameFailed', { message: result.message ?? '' })
  }
}
</script>

<template>
  <Dialog
    size="sm"
    :open="item !== null"
    :title="t('recents.renameTitle')"
    :close-label="t('common.close')"
    @update:open="(value) => value || $emit('close')"
    @open-auto-focus="focusName"
  >
    <form id="rename-notebook" ref="form" @submit.prevent="submit">
      <Input v-model="name" :label="t('recents.name')" :error="error" />
    </form>
    <template #footer>
      <Button @click="$emit('close')">{{ t('common.cancel') }}</Button>
      <Button
        variant="primary"
        type="submit"
        form="rename-notebook"
        :disabled="busy || invalid !== null"
      >
        {{ t('recents.renameConfirm') }}
      </Button>
    </template>
  </Dialog>
</template>
