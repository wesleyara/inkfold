<script lang="ts">
const NAVIGATION_KEYS = /^(Tab|Home|End|Arrow(Up|Down|Left|Right))$/

/** Whether the last input was a key that moves the focus. */
let movedByKeyboard = false
globalThis.document?.addEventListener(
  'keydown',
  (event) => (movedByKeyboard = NAVIGATION_KEYS.test(event.key)),
  true,
)
globalThis.document?.addEventListener('pointerdown', () => (movedByKeyboard = false), true)
</script>

<script setup lang="ts">
import { TooltipArrow, TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from 'reka-ui'
import { computed, ref } from 'vue'
import Kbd from './Kbd.vue'

const props = withDefaults(
  defineProps<{
    content: string
    /** Optional platform-neutral shortcut shown in mono next to the text. */
    shortcut?: string
    side?: 'top' | 'right' | 'bottom' | 'left'
    disabled?: boolean
  }>(),
  { side: 'bottom' },
)

// Attrs and listeners go to the child, so another trigger (a menu) can wrap the tooltip.
defineOptions({ inheritAttrs: false })

const open = ref(false)
/**
 * Reka's `disabled` neither closes a tooltip already on screen nor cancels a pending one, so what
 * is shown depends on it here.
 */
const shown = computed({
  get: () => open.value && !props.disabled,
  set: (value) => {
    if (!value || !focusRestored) open.value = value
  },
})

/** Set while handling a focus the user did not move here, which must not show the tooltip. */
let focusRestored = false

/**
 * A closing dialog or menu gives the focus back to the button that opened it, and reka would show
 * the tooltip for that: only a focus moved with the keyboard shows it.
 */
function onFocus(): void {
  focusRestored = !movedByKeyboard
  if (focusRestored) setTimeout(() => (focusRestored = false))
}
</script>

<template>
  <TooltipRoot v-model:open="shown" :disabled="disabled">
    <TooltipTrigger as-child v-bind="$attrs" @focus.capture="onFocus">
      <slot />
    </TooltipTrigger>
    <TooltipPortal>
      <TooltipContent :side="side" :side-offset="6" class="tooltip">
        <span>{{ content }}</span>
        <Kbd v-if="shortcut" :shortcut="shortcut" inverted />
        <TooltipArrow class="tooltip__arrow" :width="10" :height="5" />
      </TooltipContent>
    </TooltipPortal>
  </TooltipRoot>
</template>

<style>
/* Unscoped: the content is teleported out of this component. */
.tooltip {
  z-index: var(--z-tooltip);
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  max-width: 18rem;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--gray-900);
  color: #f1f3f6;
  font-family: var(--font-ui);
  font-size: var(--text-sm);
  line-height: var(--leading-tight);
  box-shadow: var(--shadow-md);
  user-select: none;
  animation: tooltip-in var(--duration-fast) var(--ease-out);
}

.dark .tooltip {
  background: var(--gray-100);
  color: var(--gray-900);
}

.dark .tooltip .kbd .kbd__key {
  border-color: rgb(16 20 28 / 0.16);
  background: rgb(16 20 28 / 0.06);
}

.tooltip__arrow {
  fill: var(--gray-900);
}

.dark .tooltip__arrow {
  fill: var(--gray-100);
}

@keyframes tooltip-in {
  from {
    opacity: 0;
    transform: translateY(-2px);
  }
}
</style>
