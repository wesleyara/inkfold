<script setup lang="ts">
import { ToolbarSeparator } from 'reka-ui'
</script>

<template>
  <ToolbarSeparator class="tool-separator" />
</template>

<style scoped>
.tool-separator {
  align-self: stretch;
  width: 1px;
  margin: var(--space-1) var(--space-1);
  background: var(--color-border);
}

.tool-separator[data-orientation='horizontal'] {
  width: auto;
  height: 1px;
  margin: var(--space-1) var(--space-1);
}
</style>
