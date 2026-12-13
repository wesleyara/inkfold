<script setup lang="ts">
/** The floating drawing tools: which tool is active, its color and width, and the eraser. */
import { Eraser, Hand, Highlighter, PenLine, SlidersHorizontal } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Button,
  ColorSwatchGroup,
  Popover,
  Slider,
  ToolGroup,
  Toolbar,
  ToolSeparator,
} from '@/components/ui'
import { INK_COLORS, useInkStore, WIDTHS, type Tool } from '@/stores/ink'

const { t } = useI18n()
const ink = useInkStore()
const open = ref(false)

const tools = computed(() => [
  { value: 'pen' as Tool, label: t('ink.tool_pen'), icon: PenLine, shortcut: 'P' },
  {
    value: 'highlighter' as Tool,
    label: t('ink.tool_highlighter'),
    icon: Highlighter,
    shortcut: 'H',
  },
  { value: 'eraser' as Tool, label: t('ink.tool_eraser'), icon: Eraser, shortcut: 'E' },
  { value: 'hand' as Tool, label: t('ink.tool_hand'), icon: Hand },
])

/** The tool that has a color, or `null` for the eraser and the hand. */
const inkTool = computed(() => (ink.tool === 'pen' || ink.tool === 'highlighter' ? ink.tool : null))
const settings = computed(() => (inkTool.value ? ink[inkTool.value] : null))

const palette = computed(() =>
  (inkTool.value ? INK_COLORS[inkTool.value] : []).map(({ id, color }) => ({
    color,
    label: t(`ink.color_${id}`),
  })),
)

const color = computed({
  get: () => settings.value?.color ?? '#000000',
  set: (value: string) => {
    if (settings.value) settings.value.color = value.toLowerCase()
  },
})

const range = computed(() => WIDTHS[inkTool.value ?? 'eraser'])
const width = computed({
  get: () => settings.value?.width ?? ink.eraserSize,
  set: (value: number) => {
    if (settings.value) settings.value.width = value
    else ink.eraserSize = value
  },
})

const eraserModes = ['stroke', 'area'] as const
</script>

<template>
  <Toolbar :label="t('ink.toolbar')" data-testid="ink-toolbar">
    <ToolGroup v-model="ink.tool" :items="tools" />
    <template v-if="inkTool">
      <ToolSeparator />
      <ColorSwatchGroup
        v-model="color"
        class="ink-toolbar__quick"
        :options="palette.slice(0, 3)"
        :label="t('ink.color')"
        size="sm"
      />
    </template>
    <ToolSeparator />
    <Popover v-model:open="open" :label="t('ink.options')">
      <template #trigger>
        <Button
          size="sm"
          variant="ghost"
          :disabled="ink.tool === 'hand'"
          :aria-label="t('ink.options')"
          :title="t('ink.options')"
        >
          <template #icon><SlidersHorizontal aria-hidden="true" /></template>
        </Button>
      </template>

      <strong class="ink-options__title">{{ t(`ink.tool_${ink.tool}`) }}</strong>

      <fieldset v-if="inkTool" class="ink-options__group">
        <legend>{{ t('ink.color') }}</legend>
        <ColorSwatchGroup v-model="color" :options="palette" :label="t('ink.color')" />
        <label class="ink-options__row">
          {{ t('ink.customColor') }}
          <input v-model="color" type="color" class="ink-options__custom" />
        </label>
      </fieldset>

      <div v-else class="ink-options__choices" role="radiogroup" :aria-label="t('ink.eraserMode')">
        <Button
          v-for="mode in eraserModes"
          :key="mode"
          size="sm"
          :variant="ink.eraserMode === mode ? 'primary' : 'secondary'"
          role="radio"
          :aria-checked="ink.eraserMode === mode"
          @click="ink.eraserMode = mode"
        >
          {{ t(`ink.eraser_${mode}`) }}
        </Button>
      </div>

      <fieldset class="ink-options__group">
        <legend>{{ inkTool ? t('ink.width') : t('ink.size') }}</legend>
        <Slider
          v-model="width"
          :label="inkTool ? t('ink.width') : t('ink.size')"
          :min="range.min"
          :max="range.max"
          :step="range.step"
          show-value
        />
        <div class="ink-options__choices">
          <Button
            v-for="preset in range.presets"
            :key="preset.id"
            size="sm"
            :variant="width === preset.width ? 'primary' : 'secondary'"
            :aria-pressed="width === preset.width"
            @click="width = preset.width"
          >
            {{ t(`ink.width_${preset.id}`) }}
          </Button>
        </div>
      </fieldset>

      <label v-if="ink.tool === 'pen'" class="ink-options__row">
        {{ t('ink.pressure') }}
        <input v-model="ink.pressure" type="checkbox" class="ink-options__check" />
      </label>
    </Popover>
  </Toolbar>
</template>

<style scoped>
.ink-toolbar__quick {
  padding: 0 var(--space-1);
}
</style>

<style>
/* Unscoped: the options are rendered through a portal. */
.ink-options__title {
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
}

.ink-options__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  border: 0;
  font-size: var(--text-sm);
}

.ink-options__group legend {
  margin-bottom: var(--space-2);
  padding: 0;
  color: var(--color-text-muted);
}

.ink-options__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.ink-options__custom {
  width: var(--control-lg);
  height: var(--control-sm);
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  cursor: pointer;
}

.ink-options__check {
  accent-color: var(--color-accent);
}

.ink-options__choices {
  display: flex;
  gap: var(--space-1-5);
}

.ink-options__choices > * {
  flex: 1;
}
</style>
