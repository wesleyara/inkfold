<script setup lang="ts">
/** A free color choice, beside the fixed swatches: the system color picker. */
defineProps<{
  /** Accessible name (translated by the caller). */
  label: string
}>()

/** `#rrggbb`. */
const model = defineModel<string>({ required: true })
</script>

<template>
  <input v-model="model" type="color" class="color-input" :aria-label="label" />
</template>

<style scoped>
.color-input {
  width: var(--control-lg);
  height: var(--control-sm);
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  cursor: pointer;
}

.color-input:hover {
  border-color: var(--color-border-strong);
}

.color-input:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}
</style>
