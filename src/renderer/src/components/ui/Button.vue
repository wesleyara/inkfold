<script setup lang="ts">
import { LoaderCircle } from 'lucide-vue-next'
import { computed } from 'vue'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant
    size?: ButtonSize
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    loading?: boolean
    block?: boolean
  }>(),
  { variant: 'secondary', size: 'md', type: 'button' },
)

const inactive = computed(() => props.disabled || props.loading)
</script>

<template>
  <button
    :type="type"
    class="btn"
    :class="[`btn--${variant}`, `btn--${size}`, { 'btn--block': block }]"
    :disabled="inactive"
    :aria-busy="loading || undefined"
  >
    <LoaderCircle v-if="loading" class="btn__spinner" aria-hidden="true" />
    <slot name="icon" />
    <span class="btn__label"><slot /></span>
    <slot name="trailing" />
  </button>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1-5);
  height: var(--control-md);
  padding: 0 var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius);
  font-family: var(--font-ui);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);
}

.btn :deep(.lucide) {
  width: var(--icon-md);
  height: var(--icon-md);
}

.btn--sm {
  height: var(--control-sm);
  padding: 0 var(--space-2);
  font-size: var(--text-sm);
  gap: var(--space-1);
}

.btn--sm :deep(.lucide) {
  width: var(--icon-sm);
  height: var(--icon-sm);
}

.btn--lg {
  height: var(--control-lg);
  padding: 0 var(--space-4);
  font-size: var(--text-base);
}

.btn--block {
  width: 100%;
}

.btn--primary {
  background: var(--color-accent);
  color: var(--color-accent-fg);
}

.btn--primary:hover:not(:disabled) {
  background: var(--color-accent-hover);
}

.btn--secondary {
  background: var(--color-bg-elevated);
  border-color: var(--color-border);
  color: var(--color-text);
  box-shadow: var(--shadow-sm);
}

.btn--secondary:hover:not(:disabled) {
  border-color: var(--color-border-strong);
}

.btn--secondary:active:not(:disabled) {
  background: var(--color-bg-muted);
}

.btn--ghost {
  background: transparent;
  color: var(--color-text);
}

.btn--ghost:hover:not(:disabled) {
  background: var(--color-bg-hover);
}

.btn--ghost:active:not(:disabled) {
  background: var(--color-bg-active);
}

.btn--danger {
  background: var(--color-error);
  color: var(--color-error-fg);
}

.btn--danger:hover:not(:disabled) {
  background: var(--color-error-hover);
}

.btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.btn[aria-busy='true'] {
  cursor: progress;
  opacity: 0.8;
}

.btn__spinner {
  animation: btn-spin 0.8s linear infinite;
}

@keyframes btn-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
