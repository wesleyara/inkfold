<script setup lang="ts">
/** The actions of a recent notebook, for both its context menu and its "⋯" menu. */
import { Copy, CopyPlus, FolderOpen, FolderSearch, PencilLine, Trash2, X } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui'

export type RecentAction =
  'open' | 'reveal' | 'rename' | 'duplicate' | 'copyPath' | 'remove' | 'trash'

const props = defineProps<{
  menu: 'context' | 'dropdown'
  /** The file is gone: only the list entry and its path are left to act on. */
  missing: boolean
}>()
defineEmits<{ action: [action: RecentAction] }>()

const { t } = useI18n()
const Item = computed(() => (props.menu === 'context' ? ContextMenuItem : DropdownMenuItem))
const Separator = computed(() =>
  props.menu === 'context' ? ContextMenuSeparator : DropdownMenuSeparator,
)
</script>

<template>
  <component :is="Item" :disabled="missing" @select="$emit('action', 'open')">
    <template #icon><FolderOpen aria-hidden="true" /></template>
    {{ t('recents.open') }}
  </component>
  <component :is="Item" :disabled="missing" @select="$emit('action', 'reveal')">
    <template #icon><FolderSearch aria-hidden="true" /></template>
    {{ t('recents.reveal') }}
  </component>
  <component :is="Separator" />
  <component :is="Item" :disabled="missing" @select="$emit('action', 'rename')">
    <template #icon><PencilLine aria-hidden="true" /></template>
    {{ t('recents.rename') }}
  </component>
  <component :is="Item" :disabled="missing" @select="$emit('action', 'duplicate')">
    <template #icon><CopyPlus aria-hidden="true" /></template>
    {{ t('recents.duplicate') }}
  </component>
  <component :is="Item" @select="$emit('action', 'copyPath')">
    <template #icon><Copy aria-hidden="true" /></template>
    {{ t('recents.copyPath') }}
  </component>
  <component :is="Separator" />
  <component :is="Item" @select="$emit('action', 'remove')">
    <template #icon><X aria-hidden="true" /></template>
    {{ t('home.removeFromList') }}
  </component>
  <component :is="Item" :disabled="missing" danger @select="$emit('action', 'trash')">
    <template #icon><Trash2 aria-hidden="true" /></template>
    {{ t('recents.trash') }}
  </component>
</template>
