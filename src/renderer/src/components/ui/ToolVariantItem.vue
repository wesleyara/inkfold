<script setup lang="ts" generic="T extends string">
/**
 * A tool with kinds, like Photoshop's: clicking the active tool again, holding it or using the
 * side button opens them next to the button. The corner mark tells there is more.
 */
import {
  PopoverAnchor,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  ToggleGroupItem,
  ToggleGroupRoot,
  ToolbarToggleItem,
} from 'reka-ui'
import { onBeforeUnmount, ref } from 'vue'
import type { ToolItem, ToolVariants } from './ToolGroup.vue'
import Tooltip from './Tooltip.vue'

const props = defineProps<{
  item: ToolItem<T>
  variants: ToolVariants
  active: boolean
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left'
}>()

const emit = defineEmits<{ activate: []; select: [variant: string] }>()

/** How long a press has to last to open the kinds. */
const HOLD_MS = 450

const open = ref(false)
const anchor = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
/** The hold already opened the panel, so the click that ends it does nothing. */
let held = false

function show(): void {
  held = true
  emit('activate')
  open.value = true
}

function startHold(event: PointerEvent): void {
  held = false
  if (event.button !== 0 || props.item.disabled) return
  timer = setTimeout(show, HOLD_MS)
}

const stopHold = (): void => clearTimeout(timer)

/** Capture phase: `active` is still what it was before this click selected the tool. */
function onClick(): void {
  if (held) held = false
  else if (props.active) open.value = !open.value
}

function choose(variant: string): void {
  emit('select', variant)
  emit('activate')
  open.value = false
}

/** A press on the button itself is handled by `onClick`, which would reopen a closed panel. */
function onInteractOutside(event: Event): void {
  if (anchor.value?.contains(event.target as Node)) event.preventDefault()
}

onBeforeUnmount(stopHold)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor as-child>
      <span ref="anchor" class="tool-group__anchor">
        <Tooltip
          :content="item.label"
          :shortcut="item.shortcut"
          :side="tooltipSide"
          :disabled="open"
        >
          <ToolbarToggleItem
            :value="item.value"
            :disabled="item.disabled"
            :aria-label="item.label"
            aria-haspopup="dialog"
            :aria-expanded="open"
            class="tool-group__item"
            @click.capture="onClick"
            @pointerdown="startHold"
            @pointerup="stopHold"
            @pointerleave="stopHold"
            @pointercancel="stopHold"
            @contextmenu.prevent="show"
          >
            <component :is="item.icon" aria-hidden="true" />
            <span class="tool-group__more" aria-hidden="true" />
          </ToolbarToggleItem>
        </Tooltip>
      </span>
    </PopoverAnchor>
    <PopoverPortal>
      <PopoverContent
        class="tool-variants"
        side="bottom"
        :side-offset="8"
        :collision-padding="8"
        :aria-label="variants.label"
        @interact-outside="onInteractOutside"
      >
        <!-- Arrows move between the kinds; Enter, Space or a click picks one. -->
        <ToggleGroupRoot
          type="single"
          orientation="vertical"
          role="radiogroup"
          class="tool-variants__list"
          :aria-label="variants.label"
          :model-value="variants.selected"
          loop
        >
          <ToggleGroupItem
            v-for="option in variants.options"
            :key="option.value"
            :value="option.value"
            role="radio"
            class="tool-variants__item"
            :aria-checked="option.value === variants.selected"
            @click="choose(option.value)"
          >
            <component :is="option.icon" aria-hidden="true" />
            {{ option.label }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
/* Unscoped: the panel is rendered through a portal. */
.tool-group__anchor {
  display: inline-flex;
}

.tool-group__more {
  position: absolute;
  right: 3px;
  bottom: 3px;
  border-left: 5px solid transparent;
  border-bottom: 5px solid currentcolor;
}

.tool-variants {
  z-index: var(--z-popover);
  padding: var(--space-1);
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) + 2px);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-lg);
  color: var(--color-text);
}

.tool-variants__list {
  display: flex;
  flex-direction: column;
}

.tool-variants__item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: var(--control-md);
  padding: 0 var(--space-3) 0 var(--space-2);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: inherit;
  font-size: var(--text-sm);
  cursor: pointer;
}

.tool-variants__item .lucide {
  width: var(--icon-md);
  height: var(--icon-md);
}

.tool-variants__item .stroke-eraser {
  font-size: var(--icon-md);
}

.tool-variants__item:hover {
  background: var(--color-bg-hover);
}

.tool-variants__item[aria-checked='true'] {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}
</style>
