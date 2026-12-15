<script setup lang="ts">
/**
 * The entries to add a blank page (default template, each template, the dialog), shared by the
 * header menu, the "+" between thumbnails and the thumbnail context menu.
 */
import { NotebookText, SlidersHorizontal } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { PAGE_TEMPLATES, type PageTemplate } from '@shared/page-template'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui'
import { usePreferencesStore } from '@/stores/preferences'

const props = defineProps<{
  /** Which kind of menu these entries are in. */
  menu: 'dropdown' | 'context'
  /** Shown on the default entry, where the shortcut does the same thing. */
  shortcut?: string
}>()

/** `add` without a template means the default one. */
defineEmits<{ add: [template?: PageTemplate | 'markdown']; more: [] }>()

const { t } = useI18n()
const preferences = usePreferencesStore()

const Item = computed(() => (props.menu === 'context' ? ContextMenuItem : DropdownMenuItem))
const Separator = computed(() =>
  props.menu === 'context' ? ContextMenuSeparator : DropdownMenuSeparator,
)
</script>

<template>
  <component :is="Item" :shortcut="shortcut" @select="$emit('add')">
    {{ t('blank.addDefault', { template: t(`blank.template_${preferences.blankTemplate}`) }) }}
  </component>
  <component :is="Separator" />
  <component
    :is="Item"
    v-for="template in PAGE_TEMPLATES"
    :key="template"
    @select="$emit('add', template)"
  >
    {{ t(`blank.template_${template}`) }}
  </component>
  <component :is="Item" @select="$emit('add', 'markdown')">
    <template #icon><NotebookText aria-hidden="true" /></template>
    {{ t('blank.markdownPage') }}
  </component>
  <component :is="Separator" />
  <component :is="Item" @select="$emit('more')">
    <template #icon><SlidersHorizontal aria-hidden="true" /></template>
    {{ t('blank.options') }}
  </component>
</template>
