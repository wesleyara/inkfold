<script setup lang="ts">
import { ContextMenuItem } from 'reka-ui'
import Kbd from './Kbd.vue'

defineProps<{
  shortcut?: string
  disabled?: boolean
  danger?: boolean
}>()

defineEmits<{ select: [event: Event] }>()
</script>

<template>
  <ContextMenuItem
    class="ui-menu__item"
    :class="{ 'ui-menu__item--danger': danger }"
    :disabled="disabled"
    @select="$emit('select', $event)"
  >
    <slot name="icon" />
    <span class="ui-menu__label"><slot /></span>
    <Kbd v-if="shortcut" :shortcut="shortcut" />
  </ContextMenuItem>
</template>
