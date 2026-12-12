<script setup lang="ts">
import { computed, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    label?: string
    /** Hidden label for inputs without a visible one (e.g. search fields). */
    ariaLabel?: string
    hint?: string
    /** Error message; also marks the field as invalid. */
    error?: string
    type?: 'text' | 'search' | 'number' | 'email' | 'url' | 'password'
    placeholder?: string
    disabled?: boolean
    size?: 'sm' | 'md'
    id?: string
  }>(),
  { type: 'text', size: 'md' },
)

const model = defineModel<string>({ default: '' })

const autoId = useId()
const inputId = computed(() => props.id ?? autoId)
const messageId = computed(() => `${inputId.value}-message`)
const message = computed(() => props.error ?? props.hint)
</script>

<template>
  <div class="field" :class="`field--${size}`">
    <label v-if="label" class="field__label" :for="inputId">{{ label }}</label>
    <div
      class="field__control"
      :data-invalid="error ? '' : undefined"
      :data-disabled="disabled ? '' : undefined"
    >
      <span v-if="$slots.leading" class="field__adornment"><slot name="leading" /></span>
      <input
        :id="inputId"
        v-model="model"
        class="field__input"
        :type="type"
        :placeholder="placeholder"
        :disabled="disabled"
        :aria-label="label ? undefined : ariaLabel"
        :aria-invalid="error ? true : undefined"
        :aria-describedby="message ? messageId : undefined"
      />
      <span v-if="$slots.trailing" class="field__adornment"><slot name="trailing" /></span>
    </div>
    <p
      v-if="message"
      :id="messageId"
      class="field__message"
      :class="{ 'field__message--error': error }"
    >
      {{ message }}
    </p>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.field__label {
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
}

.field__control {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: var(--control-md);
  padding: 0 var(--space-2-5);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  transition:
    border-color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out);
}

.field--sm .field__control {
  height: var(--control-sm);
  padding: 0 var(--space-2);
}

.field__control:hover:not([data-disabled]) {
  border-color: var(--color-text-muted);
}

.field__control:focus-within {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 3px var(--color-accent-subtle);
}

.field__control[data-invalid] {
  border-color: var(--color-error);
}

.field__control[data-invalid]:focus-within {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-error) 18%, transparent);
}

.field__control[data-disabled] {
  background: var(--color-bg-muted);
  opacity: 0.6;
}

.field__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: var(--text-base);
  outline: none;
}

.field--sm .field__input {
  font-size: var(--text-md);
}

.field__input::placeholder {
  color: var(--color-text-muted);
}

.field__input:disabled {
  cursor: not-allowed;
}

.field__adornment {
  display: inline-flex;
  color: var(--color-text-muted);
}

.field__adornment :deep(.lucide) {
  width: var(--icon-md);
  height: var(--icon-md);
}

.field__message {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.field__message--error {
  color: var(--color-error);
}
</style>
