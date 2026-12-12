<script setup lang="ts">
/**
 * Inkfold logo mark: a page with a folded corner and one pen stroke.
 * The outline follows the text color and the stroke uses the accent token, so it
 * adapts to both themes. Decorative by default; pass `label` to expose it.
 */
const props = withDefaults(defineProps<{ size?: number; label?: string }>(), { size: 20 })
</script>

<template>
  <svg
    class="brand-mark"
    viewBox="0 0 32 32"
    :width="props.size"
    :height="props.size"
    :role="props.label ? 'img' : undefined"
    :aria-label="props.label"
    :aria-hidden="props.label ? undefined : 'true'"
  >
    <path
      class="brand-mark__page"
      d="M9 4h10.5L26 10.5V26a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
    />
    <path class="brand-mark__page" d="M19.5 4v4.5a2 2 0 0 0 2 2H26" />
    <path class="brand-mark__ink" d="M11 21.5c2.2-3.2 4.2-3.2 5.2-.6.9 2.4 2.7 2.3 5.3-1.4" />
  </svg>
</template>

<style scoped>
.brand-mark {
  flex-shrink: 0;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.brand-mark__page {
  stroke: currentColor;
  stroke-width: 2.4;
}

.brand-mark__ink {
  stroke: var(--color-accent);
  stroke-width: 3;
}
</style>
