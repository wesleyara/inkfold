<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

withDefaults(
  defineProps<{
    /** Accessible name of the panel. */
    label: string
    side?: 'top' | 'right' | 'bottom' | 'left'
    align?: 'start' | 'center' | 'end'
  }>(),
  { side: 'bottom', align: 'center' },
)

const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <slot name="trigger" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        class="popover"
        :side="side"
        :align="align"
        :side-offset="8"
        :collision-padding="8"
        :aria-label="label"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
/* Unscoped: the content is rendered through a portal. */
.popover {
  z-index: var(--z-popover);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 16rem;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) + 2px);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-lg);
  color: var(--color-text);
}
</style>
