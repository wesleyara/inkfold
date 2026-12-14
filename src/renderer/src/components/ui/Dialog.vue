<script setup lang="ts">
import { X } from 'lucide-vue-next'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui'

withDefaults(
  defineProps<{
    title: string
    description?: string
    /** Accessible label of the close button (translated by the caller). */
    closeLabel: string
    size?: 'sm' | 'md' | 'lg'
  }>(),
  { size: 'md' },
)

const open = defineModel<boolean>('open', { default: false })

/** Fired before the dialog focuses its first control; `preventDefault` to focus another one. */
defineEmits<{ openAutoFocus: [event: Event] }>()
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="dialog-overlay" />
      <DialogContent
        class="dialog"
        :class="`dialog--${size}`"
        @open-auto-focus="$emit('openAutoFocus', $event)"
      >
        <header class="dialog__header">
          <div class="dialog__heading">
            <DialogTitle class="dialog__title">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="dialog__description">
              {{ description }}
            </DialogDescription>
          </div>
          <DialogClose class="dialog__close" :aria-label="closeLabel">
            <X aria-hidden="true" />
          </DialogClose>
        </header>
        <div class="dialog__body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="dialog__footer">
          <slot name="footer" />
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
/* Unscoped: the content is teleported out of this component. */
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-dialog);
  background: var(--color-overlay);
  animation: dialog-fade var(--duration-normal) var(--ease-out);
}

.dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: var(--z-dialog);
  display: flex;
  flex-direction: column;
  width: min(calc(100vw - 2rem), 30rem);
  max-height: calc(100vh - 4rem);
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) + 4px);
  background: var(--color-bg-elevated);
  color: var(--color-text);
  box-shadow: var(--shadow-lg);
  transform: translate(-50%, -50%);
  animation: dialog-in var(--duration-normal) var(--ease-out);
}

.dialog--sm {
  width: min(calc(100vw - 2rem), 24rem);
}

.dialog--lg {
  width: min(calc(100vw - 2rem), 52rem);
}

.dialog__header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-5) var(--space-3);
}

.dialog__heading {
  flex: 1;
  min-width: 0;
}

.dialog__title {
  font-size: var(--text-xl);
}

.dialog__description {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
  font-size: var(--text-base);
}

.dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-sm);
  height: var(--control-sm);
  margin: calc(var(--space-1) * -1) calc(var(--space-1) * -1) 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.dialog__close:hover {
  background: var(--color-bg-hover);
  color: var(--color-text);
}

.dialog__close .lucide {
  width: var(--icon-md);
  height: var(--icon-md);
}

.dialog__body {
  flex: 1;
  min-height: 0;
  padding: 0 var(--space-5) var(--space-5);
  overflow: auto;
  font-size: var(--text-base);
}

.dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-5);
  border-top: 1px solid var(--color-border);
  background: var(--color-bg);
  border-radius: 0 0 calc(var(--radius) + 4px) calc(var(--radius) + 4px);
}

@keyframes dialog-fade {
  from {
    opacity: 0;
  }
}

@keyframes dialog-in {
  from {
    opacity: 0;
    transform: translate(-50%, calc(-50% + 4px));
  }
}
</style>
