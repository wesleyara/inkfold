<script setup lang="ts">
/** Sizes picked by dots of matching proportion, for use inside a `Toolbar`. */
import { ToolbarToggleGroup, ToolbarToggleItem } from 'reka-ui'
import { computed } from 'vue'

export interface SizeOption {
  value: number
  label: string
}

const props = defineProps<{
  options: SizeOption[]
  /** Accessible name of the group. */
  label: string
  /** The largest possible size, which gets the largest dot. */
  max: number
}>()

/** May be a size that is not among the options, and then none is marked. */
const model = defineModel<number>({ required: true })

const selected = computed(() => String(model.value))

function onUpdate(value: unknown): void {
  // Clicking the selected size again keeps it.
  if (typeof value === 'string' && value) model.value = Number(value)
}

/** The sizes keep their order without filling the toolbar. */
const dot = (value: number): string => `${Math.round(6 + (value / props.max) * 22)}px`
</script>

<template>
  <ToolbarToggleGroup
    type="single"
    class="size-group"
    :aria-label="label"
    :model-value="selected"
    @update:model-value="onUpdate"
  >
    <ToolbarToggleItem
      v-for="option in options"
      :key="option.value"
      :value="String(option.value)"
      class="size-group__item"
      :aria-label="option.label"
      :title="option.label"
    >
      <span :style="{ width: dot(option.value), height: dot(option.value) }" />
    </ToolbarToggleItem>
  </ToolbarToggleGroup>
</template>

<style scoped>
.size-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-0-5);
}

.size-group__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-md);
  height: var(--control-md);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
}

.size-group__item:hover {
  background: var(--color-bg-hover);
}

.size-group__item span {
  border: 1.5px solid var(--color-text);
  border-radius: 50%;
}

.size-group__item[aria-pressed='true'] {
  background: var(--color-accent-subtle);
}

.size-group__item[aria-pressed='true'] span {
  border-color: var(--color-accent);
  background: var(--color-accent);
}
</style>
