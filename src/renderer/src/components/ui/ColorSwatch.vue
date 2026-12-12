<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { computed } from 'vue'
import { readableOn } from '@/lib/color'

const props = withDefaults(
  defineProps<{
    /** Hex color, e.g. `#2c55c9`. */
    color: string
    /** Accessible name of the color (translated by the caller). */
    label: string
    selected?: boolean
    size?: 'sm' | 'md'
  }>(),
  { size: 'md' },
)

const checkColor = computed(() => readableOn(props.color))
</script>

<template>
  <button
    type="button"
    class="swatch"
    :class="`swatch--${size}`"
    :style="{ '--swatch': color }"
    :aria-label="label"
    :title="label"
    :data-selected="selected || undefined"
  >
    <Check
      v-if="selected"
      class="swatch__check"
      :style="{ color: checkColor }"
      aria-hidden="true"
    />
  </button>
</template>

<style scoped>
.swatch {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
  background: var(--swatch);
  /* Inner hairline keeps white and near-background colors visible in both themes. */
  --swatch-ring: color-mix(in srgb, var(--color-text) 22%, transparent);
  box-shadow: inset 0 0 0 1px var(--swatch-ring);
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-out);
}

.swatch--sm {
  width: 18px;
  height: 18px;
}

.swatch:hover {
  transform: scale(1.08);
}

.swatch[data-selected] {
  box-shadow:
    inset 0 0 0 1px var(--swatch-ring),
    0 0 0 2px var(--color-bg-elevated),
    0 0 0 3.5px var(--color-border-strong);
}

.swatch__check {
  width: 12px;
  height: 12px;
  stroke-width: 2.5;
}

.swatch--sm .swatch__check {
  width: 10px;
  height: 10px;
}
</style>
