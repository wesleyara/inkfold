<script setup lang="ts" generic="T extends string">
import { ToolbarToggleGroup, ToolbarToggleItem } from 'reka-ui'
import type { Component } from 'vue'
import Tooltip from './Tooltip.vue'
import ToolVariantItem from './ToolVariantItem.vue'

export interface ToolItem<V extends string = string> {
  value: V
  label: string
  icon: Component
  shortcut?: string
  disabled?: boolean
  /** Kinds of this tool, picked from a panel on the button itself. */
  variants?: ToolVariants
}

export interface ToolVariants {
  /** Accessible name of the panel. */
  label: string
  selected: string
  options: { value: string; label: string; icon: Component; shortcut?: string }[]
}

defineProps<{
  items: ToolItem<T>[]
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left'
}>()

/** Exactly one tool is always active: deselecting the current one is ignored. */
const model = defineModel<T>({ required: true })

defineEmits<{ variant: [tool: T, variant: string] }>()

function onUpdate(value: unknown): void {
  if (typeof value === 'string' && value) model.value = value as T
}
</script>

<template>
  <ToolbarToggleGroup
    type="single"
    class="tool-group"
    :model-value="model"
    @update:model-value="onUpdate"
  >
    <template v-for="item in items" :key="item.value">
      <ToolVariantItem
        v-if="item.variants"
        :item="item"
        :variants="item.variants"
        :active="model === item.value"
        :tooltip-side="tooltipSide"
        @activate="model = item.value"
        @select="$emit('variant', item.value, $event)"
      />
      <Tooltip v-else :content="item.label" :shortcut="item.shortcut" :side="tooltipSide">
        <ToolbarToggleItem
          :value="item.value"
          :disabled="item.disabled"
          :aria-label="item.label"
          class="tool-group__item"
        >
          <component :is="item.icon" aria-hidden="true" />
        </ToolbarToggleItem>
      </Tooltip>
    </template>
  </ToolbarToggleGroup>
</template>

<style>
/*
 * Unscoped: each item is rendered through two as-child layers (TooltipTrigger and
 * ToolbarToggleItem), which drops the scoped data attribute.
 */
.tool-group {
  display: inline-flex;
  gap: var(--space-0-5);
  flex-direction: inherit;
}

.tool-group__item {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-md);
  height: var(--control-md);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);
}

.tool-group__item .lucide {
  width: var(--icon-lg);
  height: var(--icon-lg);
}

.tool-group__item:hover:not([data-disabled]) {
  background: var(--color-bg-hover);
}

/* aria-pressed, not data-state: the wrapping Tooltip trigger owns data-state. */
.tool-group__item[aria-pressed='true'] {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.tool-group__item[data-disabled] {
  color: var(--color-text-disabled);
  cursor: not-allowed;
}
</style>
