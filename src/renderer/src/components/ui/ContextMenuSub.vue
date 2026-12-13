<script setup lang="ts">
/** An entry of a `ContextMenu` that opens a menu of its own with the default slot. */
import { ChevronRight } from 'lucide-vue-next'
import {
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from 'reka-ui'

defineProps<{ label: string; disabled?: boolean }>()
</script>

<template>
  <ContextMenuSub>
    <ContextMenuSubTrigger class="ui-menu__item" :disabled="disabled">
      <slot name="icon" />
      <span class="ui-menu__label">{{ label }}</span>
      <ChevronRight class="ui-menu__chevron" aria-hidden="true" />
    </ContextMenuSubTrigger>
    <ContextMenuPortal>
      <ContextMenuSubContent class="ui-menu" :side-offset="4">
        <slot />
      </ContextMenuSubContent>
    </ContextMenuPortal>
  </ContextMenuSub>
</template>
