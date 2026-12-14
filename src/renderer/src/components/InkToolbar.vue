<script setup lang="ts">
/** The floating drawing tools: which tool is active, its color and width, and the eraser. */
import {
  ClipboardPaste,
  Copy,
  Eraser,
  Hand,
  Highlighter,
  Lasso,
  PenLine,
  SlidersHorizontal,
  SquareDashed,
  Trash2,
} from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Button,
  ColorInput,
  ColorSwatchGroup,
  IconButton,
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
import { INK_COLORS, useInkStore, WIDTHS, type LassoMode, type Tool } from '@/stores/ink'
import { useSelectionStore } from '@/stores/selection'
import StrokeEraserIcon from './StrokeEraserIcon.vue'

const { t } = useI18n()
const ink = useInkStore()
const selection = useSelectionStore()
const open = ref(false)

const eraserModes = computed(() =>
  (['area', 'stroke'] as const).map((mode) => ({
    value: mode,
    label: t(`ink.eraser_${mode}`),
    icon: mode === 'area' ? Eraser : StrokeEraserIcon,
  })),
)
const eraser = computed(() => eraserModes.value.find((mode) => mode.value === ink.eraserMode)!)

const lassoModes = computed(() =>
  (['free', 'rect'] as const).map((mode) => ({
    value: mode,
    label: t(`ink.lasso_${mode}`),
    icon: mode === 'free' ? Lasso : SquareDashed,
  })),
)
const lasso = computed(() => lassoModes.value.find((mode) => mode.value === ink.lassoMode)!)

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
  {
    value: 'lasso' as Tool,
    label: lasso.value.label,
    icon: lasso.value.icon,
    shortcut: SHORTCUTS.lasso,
    variants: {
      label: t('ink.lassoShape'),
      selected: ink.lassoMode,
      options: lassoModes.value,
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

function setVariant(tool: Tool, mode: string): void {
  if (tool === 'lasso') ink.lassoMode = mode as LassoMode
  else ink.eraserMode = mode as EraserMode
}

/** A selection of highlighter ink only is recolored from the highlighter colors. */
const selectionPalette = computed(() => {
  const marker = selection.strokes.every((s) => s.tool === 'highlighter')
  return INK_COLORS[marker ? 'highlighter' : 'pen'].map(({ id, color }) => ({
    color,
    label: t(`ink.color_${id}`),
  }))
})

/** The color the whole selection has, or none marked when it has several. */
const selectionColor = computed({
  get: () => {
    const colors = new Set(selection.strokes.map((s) => s.color.slice(0, 7).toLowerCase()))
    return colors.size === 1 ? [...colors][0]! : ''
  },
  set: (value: string) => selection.recolor(value),
})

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
    <template v-if="ink.tool === 'lasso'">
      <template v-if="selection.hasSelection">
        <ToolSeparator />
        <ColorSwatchGroup
          v-model="selectionColor"
          :options="selectionPalette"
          :label="t('ink.selectionColor')"
          size="sm"
        />
      </template>
      <ToolSeparator />
      <IconButton
        size="sm"
        :label="t('ink.copy')"
        :shortcut="SHORTCUTS.copy"
        :disabled="!selection.hasSelection"
        @click="selection.copy()"
      >
        <Copy />
      </IconButton>
      <IconButton
        size="sm"
        :label="t('ink.paste')"
        :shortcut="SHORTCUTS.paste"
        :disabled="!selection.canPaste"
        @click="selection.paste()"
      >
        <ClipboardPaste />
      </IconButton>
      <IconButton
        size="sm"
        :label="t('ink.deleteSelection')"
        :shortcut="SHORTCUTS.deleteSelection"
        :disabled="!selection.hasSelection"
        @click="selection.remove()"
      >
        <Trash2 />
      </IconButton>
    </template>
    <ToolSeparator />
    <Popover v-model:open="open" :label="t('ink.options')">
      <template #trigger>
        <Button
          size="sm"
          variant="ghost"
          :disabled="ink.tool === 'hand' || ink.tool === 'lasso'"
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
