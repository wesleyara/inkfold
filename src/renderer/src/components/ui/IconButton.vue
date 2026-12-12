<script setup lang="ts">
import Tooltip from './Tooltip.vue'

// The root is the renderless Tooltip, so listeners and attrs go to the <button>.
defineOptions({ inheritAttrs: false })

withDefaults(
  defineProps<{
    /** Accessible name; also the tooltip text. */
    label: string
    shortcut?: string
    variant?: 'ghost' | 'secondary'
    size?: 'sm' | 'md' | 'lg'
    disabled?: boolean
    /** Toggle-like buttons: sets aria-pressed. */
    pressed?: boolean
    tooltipSide?: 'top' | 'right' | 'bottom' | 'left'
  }>(),
  { variant: 'ghost', size: 'md', pressed: undefined },
)
</script>

<template>
  <Tooltip :content="label" :shortcut="shortcut" :side="tooltipSide">
    <button
      v-bind="$attrs"
      type="button"
      class="icon-btn"
      :class="[`icon-btn--${variant}`, `icon-btn--${size}`]"
      :aria-label="label"
      :aria-pressed="pressed"
      :disabled="disabled"
    >
      <slot />
    </button>
  </Tooltip>
</template>

<style scoped>
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-md);
  height: var(--control-md);
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-out);
}

.icon-btn :deep(.lucide) {
  width: var(--icon-md);
  height: var(--icon-md);
}

.icon-btn--sm {
  width: var(--control-sm);
  height: var(--control-sm);
}

.icon-btn--sm :deep(.lucide) {
  width: var(--icon-sm);
  height: var(--icon-sm);
}

.icon-btn--lg {
  width: var(--control-lg);
  height: var(--control-lg);
}

.icon-btn--lg :deep(.lucide) {
  width: var(--icon-lg);
  height: var(--icon-lg);
}

.icon-btn--secondary {
  background: var(--color-bg-elevated);
  border-color: var(--color-border);
  box-shadow: var(--shadow-sm);
}

.icon-btn:hover:not(:disabled) {
  background: var(--color-bg-hover);
}

.icon-btn--secondary:hover:not(:disabled) {
  background: var(--color-bg-elevated);
  border-color: var(--color-border-strong);
}

.icon-btn:active:not(:disabled) {
  background: var(--color-bg-active);
}

.icon-btn[aria-pressed='true'] {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.icon-btn:disabled {
  color: var(--color-text-disabled);
  cursor: not-allowed;
}
</style>
