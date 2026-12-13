<script setup lang="ts">
/** The floating drawing tools: which tool is active, its color and width, and the eraser. */
import { Eraser, Hand, Highlighter, PenLine, SlidersHorizontal } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Button,
  ColorInput,
  ColorSwatchGroup,
  Popover,
  SizePresetGroup,
  Slider,
  Toggle,
  ToolGroup,
  Toolbar,
  ToolSeparator,
} from '@/components/ui'
import type { EraserMode } from '@shared/ink'
import { SHORTCUTS } from '@/lib/shortcuts'
import { INK_COLORS, useInkStore, WIDTHS, type Tool } from '@/stores/ink'
import StrokeEraserIcon from './StrokeEraserIcon.vue'

const { t } = useI18n()
const ink = useInkStore()
const open = ref(false)

const eraserModes = computed(() =>
  (['area', 'stroke'] as const).map((mode) => ({
    value: mode,
    label: t(`ink.eraser_${mode}`),
    icon: mode === 'area' ? Eraser : StrokeEraserIcon,
  })),
)
const eraser = computed(() => eraserModes.value.find((mode) => mode.value === ink.eraserMode)!)

const tools = computed(() => [
  { value: 'pen' as Tool, label: t('ink.tool_pen'), icon: PenLine, shortcut: 'P' },
  {
    value: 'highlighter' as Tool,
    label: t('ink.tool_highlighter'),
    icon: Highlighter,
    shortcut: 'H',
  },
  {
    value: 'eraser' as Tool,
    label: eraser.value.label,
    icon: eraser.value.icon,
    shortcut: SHORTCUTS.eraser,
    variants: {
      label: t('ink.eraserMode'),
      selected: ink.eraserMode,
      options: eraserModes.value,
    },
  },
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

/** The options title names the eraser in use, not just "Eraser". */
const title = computed(() =>
  ink.tool === 'eraser' ? eraser.value.label : t(`ink.tool_${ink.tool}`),
)

function setVariant(_tool: Tool, mode: string): void {
  ink.eraserMode = mode as EraserMode
}

const eraserSizes = computed(() =>
  WIDTHS.eraser.presets.map(({ id, width }) => ({ value: width, label: t(`ink.width_${id}`) })),
)
</script>

<template>
  <Toolbar :label="t('ink.toolbar')" data-testid="ink-toolbar">
    <ToolGroup v-model="ink.tool" :items="tools" @variant="setVariant" />
    <template v-if="ink.tool === 'eraser'">
      <ToolSeparator />
      <SizePresetGroup
        v-model="ink.eraserSize"
        :options="eraserSizes"
        :label="t('ink.size')"
        :max="WIDTHS.eraser.max"
      />
      <output class="ink-toolbar__value" data-testid="eraser-size">{{ ink.eraserSize }}</output>
    </template>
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

      <strong class="ink-options__title">{{ title }}</strong>

      <fieldset v-if="inkTool" class="ink-options__group">
        <legend>{{ t('ink.color') }}</legend>
        <ColorSwatchGroup v-model="color" :options="palette" :label="t('ink.color')" />
        <div class="ink-options__row">
          <span aria-hidden="true">{{ t('ink.customColor') }}</span>
          <ColorInput v-model="color" :label="t('ink.customColor')" />
        </div>
      </fieldset>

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

      <Toggle v-if="ink.tool === 'pen'" v-model:pressed="ink.pressure" size="sm">
        {{ t('ink.pressure') }}
      </Toggle>
    </Popover>
  </Toolbar>
</template>

<style scoped>
.ink-toolbar__quick {
  padding: 0 var(--space-1);
}

.ink-toolbar__value {
  min-width: 2ch;
  padding: 0 var(--space-1);
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  text-align: right;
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

.ink-options__choices {
  display: flex;
  gap: var(--space-1-5);
}

.ink-options__choices > * {
  flex: 1;
}
</style>
