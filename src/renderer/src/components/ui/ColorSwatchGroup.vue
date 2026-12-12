<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import ColorSwatch from './ColorSwatch.vue'

export interface SwatchOption {
  color: string
  label: string
}

withDefaults(
  defineProps<{
    options: SwatchOption[]
    /** Accessible name of the group. */
    label: string
    size?: 'sm' | 'md'
  }>(),
  { size: 'md' },
)

/** Always one color selected: clicking the selected swatch keeps it. */
const model = defineModel<string>({ required: true })

function onUpdate(value: unknown): void {
  if (typeof value === 'string' && value) model.value = value
}
</script>

<template>
  <ToggleGroupRoot
    type="single"
    class="swatch-group"
    :aria-label="label"
    :model-value="model"
    loop
    @update:model-value="onUpdate"
  >
    <ToggleGroupItem v-for="option in options" :key="option.color" :value="option.color" as-child>
      <ColorSwatch
        :color="option.color"
        :label="option.label"
        :selected="option.color.toLowerCase() === model.toLowerCase()"
        :size="size"
      />
    </ToggleGroupItem>
  </ToggleGroupRoot>
</template>

<style scoped>
.swatch-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
</style>
