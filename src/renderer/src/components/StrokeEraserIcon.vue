<script setup lang="ts">
/** The eraser with a line beside it: the one that takes whole strokes. */
import { Eraser, Spline } from 'lucide-vue-next'
</script>

<template>
  <span class="stroke-eraser" aria-hidden="true">
    <Eraser />
    <Spline class="stroke-eraser__badge" />
  </span>
</template>

<style>
/* Unscoped: the icon is placed by the toolbar and the variants panel, which size `.lucide`. */
.stroke-eraser {
  position: relative;
  display: inline-flex;
}

.stroke-eraser .lucide.stroke-eraser__badge {
  position: absolute;
  top: -0.3em;
  right: -0.35em;
  width: 0.65em;
  height: 0.65em;
  stroke-width: 3;
}
</style>
