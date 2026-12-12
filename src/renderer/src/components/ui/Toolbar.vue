<script setup lang="ts">
import { ToolbarRoot } from 'reka-ui'

withDefaults(
  defineProps<{
    /** Accessible name of the toolbar. */
    label: string
    orientation?: 'horizontal' | 'vertical'
  }>(),
  { orientation: 'horizontal' },
)
</script>

<template>
  <ToolbarRoot
    class="toolbar"
    :class="`toolbar--${orientation}`"
    :orientation="orientation"
    :aria-label="label"
    loop
  >
    <slot />
  </ToolbarRoot>
</template>

<style scoped>
.toolbar {
  display: inline-flex;
  align-items: center;
  gap: var(--space-0-5);
  padding: var(--space-1);
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) + 2px);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-sm);
}

.toolbar--vertical {
  flex-direction: column;
}
</style>
