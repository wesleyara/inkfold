<script setup lang="ts" generic="T extends string">
import { Check, ChevronDown } from 'lucide-vue-next'
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'

export interface SelectOption<V extends string = string> {
  value: V
  label: string
  /** Language of the label, when it is not the app's. */
  lang?: string
}

defineProps<{
  options: readonly SelectOption<T>[]
  /** Accessible name of the field. */
  label: string
  disabled?: boolean
}>()

const model = defineModel<T>({ required: true })
</script>

<template>
  <SelectRoot v-model="model" :disabled="disabled">
    <SelectTrigger class="select" :aria-label="label">
      <SelectValue class="select__value" />
      <ChevronDown aria-hidden="true" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent class="ui-menu select__content" position="popper" :side-offset="4">
        <SelectViewport>
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            :lang="option.lang"
            class="ui-menu__item"
          >
            <span class="select__check">
              <SelectItemIndicator><Check aria-hidden="true" /></SelectItemIndicator>
            </span>
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style scoped>
.select {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 13rem;
  height: var(--control-md);
  padding: 0 var(--space-2);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  color: var(--color-text);
  font-size: var(--text-md);
  cursor: pointer;
}

.select:hover:not([data-disabled]) {
  background: var(--color-bg-hover);
}

.select[data-disabled] {
  color: var(--color-text-disabled);
  cursor: not-allowed;
}

.select .lucide {
  width: var(--icon-md);
  height: var(--icon-md);
  color: var(--color-text-muted);
}

.select__value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

<style>
/* Unscoped: the list is teleported, and it must open above dialogs. */
.ui-menu.select__content {
  z-index: var(--z-tooltip);
  min-width: var(--reka-select-trigger-width);
  max-height: var(--reka-select-content-available-height);
  overflow: auto;
}

.select__check {
  display: inline-flex;
  width: var(--icon-md);
}
</style>
