<script setup lang="ts">
import { computed } from 'vue'
import { formatShortcut, shortcutLabel, type Platform } from '@/lib/shortcut'

const props = defineProps<{
  /** Platform-neutral shortcut, e.g. `Mod+Shift+Z`. */
  shortcut: string
  platform?: Platform
  /** Render on dark surfaces (tooltips). */
  inverted?: boolean
}>()

const keys = computed(() => formatShortcut(props.shortcut, props.platform))
const label = computed(() => shortcutLabel(props.shortcut, props.platform))
</script>

<template>
  <kbd class="kbd" :class="{ 'kbd--inverted': inverted }" :aria-label="label">
    <span v-for="(key, i) in keys" :key="i" class="kbd__key" aria-hidden="true">{{ key }}</span>
  </kbd>
</template>

<style scoped>
.kbd {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  line-height: 1;
  color: var(--color-text-muted);
}

.kbd__key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 var(--space-1);
  border: 1px solid var(--color-border);
  border-bottom-width: 2px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.kbd--inverted {
  color: inherit;
}

.kbd--inverted .kbd__key {
  border-color: rgb(255 255 255 / 0.18);
  background: rgb(255 255 255 / 0.08);
}
</style>
