<script setup lang="ts">
import { Toggle } from 'reka-ui'

withDefaults(
  defineProps<{
    disabled?: boolean
    size?: 'sm' | 'md'
    /** Accessible name; required when the toggle shows only an icon. */
    label?: string
  }>(),
  { size: 'md' },
)

const pressed = defineModel<boolean>('pressed', { default: false })
</script>

<template>
  <Toggle
    v-model="pressed"
    class="toggle"
    :class="`toggle--${size}`"
    :disabled="disabled"
    :aria-label="label"
  >
    <slot />
  </Toggle>
</template>

<style scoped>
.toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1-5);
  height: var(--control-md);
  min-width: var(--control-md);
  padding: 0 var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  color: var(--color-text);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);
}

.toggle :deep(.lucide) {
  width: var(--icon-md);
  height: var(--icon-md);
}

.toggle--sm {
  height: var(--control-sm);
  min-width: var(--control-sm);
  padding: 0 var(--space-1-5);
  font-size: var(--text-sm);
}

.toggle:hover:not([data-disabled]) {
  border-color: var(--color-border-strong);
}

.toggle[data-state='on'] {
  border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.toggle[data-disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
