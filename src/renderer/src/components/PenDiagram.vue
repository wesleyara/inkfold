<script setup lang="ts">
/** A drawing of the configured pen, lighting up what is being pressed. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PressSource } from '@shared/input'

const props = defineProps<{
  buttons: number
  hasEraser: boolean
  active: PressSource | null
}>()

const { t } = useI18n()

/** Button 1 is the closest to the tip. */
const sides = computed(() =>
  Array.from({ length: props.buttons }, (_, i) => ({
    source: `side${i + 1}`,
    number: i + 1,
    x: 62 + i * 40,
  })),
)
</script>

<template>
  <svg class="pen" viewBox="0 0 240 44" role="img" :aria-label="t('pen.diagram')">
    <path
      class="pen__part"
      :class="{ 'pen__part--active': active === 'tip' }"
      data-part="tip"
      d="M4 22 L36 12 V32 Z"
    />
    <rect class="pen__part" x="36" y="10" width="172" height="24" rx="4" />
    <path
      v-if="hasEraser"
      class="pen__part"
      :class="{ 'pen__part--active': active === 'eraser' }"
      data-part="eraser"
      d="M208 10 H224 A12 12 0 0 1 224 34 H208 Z"
    />
    <g
      v-for="side in sides"
      :key="side.source"
      :class="{ 'pen__part--active': active === side.source }"
      :data-part="side.source"
    >
      <rect class="pen__button" :x="side.x" y="4" width="32" height="18" rx="9" />
      <text class="pen__number" :x="side.x + 16" y="17">{{ side.number }}</text>
    </g>
  </svg>
</template>

<style scoped>
.pen {
  width: 100%;
  max-width: 24rem;
  align-self: center;
  flex: none;
}

.pen__part,
.pen__button {
  fill: var(--color-bg-muted);
  stroke: var(--color-border-strong);
}

.pen__number {
  fill: var(--color-text);
  font-size: var(--text-sm);
  text-anchor: middle;
}

.pen__part.pen__part--active,
.pen__part--active .pen__button {
  fill: var(--color-accent);
  stroke: var(--color-accent);
}

.pen__part--active .pen__number {
  fill: var(--color-accent-fg);
}
</style>
