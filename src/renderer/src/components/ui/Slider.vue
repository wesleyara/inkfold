<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    /** Accessible name of the thumb. */
    label: string
    min?: number
    max?: number
    step?: number
    disabled?: boolean
    /** Show the current value in mono next to the track. */
    showValue?: boolean
    formatValue?: (value: number) => string
  }>(),
  { min: 0, max: 100, step: 1 },
)

const model = defineModel<number>({ required: true })

/** reka-ui works with arrays (multi-thumb); this component exposes a single number. */
const values = computed<number[]>({
  get: () => [model.value],
  set: (next) => {
    const value = next[0]
    if (value !== undefined) model.value = value
  },
})

const display = computed(() =>
  props.formatValue ? props.formatValue(model.value) : String(model.value),
)
</script>

<template>
  <div class="slider" :data-disabled="disabled || undefined">
    <SliderRoot
      v-model="values"
      class="slider__root"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
    >
      <SliderTrack class="slider__track">
        <SliderRange class="slider__range" />
      </SliderTrack>
      <SliderThumb class="slider__thumb" :aria-label="label" :aria-valuetext="display" />
    </SliderRoot>
    <output v-if="showValue" class="slider__value">{{ display }}</output>
  </div>
</template>

<style scoped>
.slider {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
}

.slider[data-disabled] {
  opacity: 0.5;
}

.slider__root {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  height: var(--control-sm);
  touch-action: none;
  user-select: none;
}

.slider__track {
  position: relative;
  flex: 1;
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--color-bg-muted);
  box-shadow: inset 0 0 0 1px var(--color-border);
}

.slider__range {
  position: absolute;
  height: 100%;
  border-radius: inherit;
  background: var(--color-accent);
}

.slider__thumb {
  display: block;
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--color-accent);
  border-radius: var(--radius-full);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-sm);
  cursor: grab;
}

.slider__thumb:active {
  cursor: grabbing;
}

.slider__value {
  min-width: 3ch;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
