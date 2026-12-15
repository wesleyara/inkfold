<script setup lang="ts">
/** The floating drawing tools: which tool is active, its color and width, and the eraser. */
import {
  Axis3d,
  Circle,
  ClipboardPaste,
  Copy,
  Eraser,
  Hand,
  Crop,
  MousePointer2,
  NotebookText,
  RotateCcw,
  RotateCw,
  Sigma,
  SquareDashed,
  Highlighter,
  Lasso,
  Minus,
  MoveUpRight,
  PenLine,
  Pentagon,
  SlidersHorizontal,
  Spline,
  Square,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Frame,
  Trash2,
  Type,
} from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Button,
  ColorInput,
  ColorSwatchGroup,
  IconButton,
  Popover,
  Select,
  SizePresetGroup,
  Slider,
  Toggle,
  ToolGroup,
  Toolbar,
  ToolSeparator,
} from '@/components/ui'
import type { EraserMode } from '@shared/ink'
import { SHAPE_KINDS, TEXT_FONTS, type ShapeKind, type TextFont } from '@shared/notebook'
import { SHORTCUTS } from '@/lib/shortcuts'
import {
  INK_COLORS,
  SHAPE_WIDTHS,
  TEXT_SIZE_PRESETS,
  useInkStore,
  WIDTHS,
  type LassoMode,
  type Tool,
} from '@/stores/ink'
import { useMarkdownEditStore } from '@/stores/markdownEdit'
import { useSelectionStore } from '@/stores/selection'
import { useTextEditStore } from '@/stores/textEdit'
import StrokeEraserIcon from './StrokeEraserIcon.vue'

const { t } = useI18n()
const ink = useInkStore()
const selection = useSelectionStore()
const markdownEdit = useMarkdownEditStore()
const textEdit = useTextEditStore()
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

const SHAPE_ICONS: Record<ShapeKind, typeof Minus> = {
  line: Minus,
  arrow: MoveUpRight,
  rect: Square,
  ellipse: Circle,
  axes: Axis3d,
  polygon: Pentagon,
  curve: Spline,
}

const shapeKinds = computed(() =>
  SHAPE_KINDS.map((kind) => ({
    value: kind,
    label: t(`ink.shape_${kind}`),
    icon: SHAPE_ICONS[kind],
  })),
)
const shape = computed(() => shapeKinds.value.find((kind) => kind.value === ink.shape)!)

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
    value: 'move' as Tool,
    label: t('ink.tool_move'),
    icon: MousePointer2,
    shortcut: SHORTCUTS.move,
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
  {
    value: 'shape' as Tool,
    label: shape.value.label,
    icon: shape.value.icon,
    shortcut: SHORTCUTS.shape,
    variants: {
      label: t('ink.shapeKind'),
      selected: ink.shape,
      options: shapeKinds.value,
    },
  },
  { value: 'text' as Tool, label: t('ink.tool_text'), icon: Type, shortcut: SHORTCUTS.text },
  { value: 'crop' as Tool, label: t('ink.tool_crop'), icon: Crop, shortcut: SHORTCUTS.crop },
  {
    value: 'block' as Tool,
    label: t('ink.tool_block'),
    icon: NotebookText,
    shortcut: SHORTCUTS.block,
  },
  { value: 'hand' as Tool, label: t('ink.tool_hand'), icon: Hand },
])

/** The tool that has a color and a width, or `null` for the eraser, the text and the hand. */
const inkTool = computed(() =>
  ink.tool === 'pen' || ink.tool === 'highlighter' || ink.tool === 'shape' ? ink.tool : null,
)
const settings = computed(() => {
  if (inkTool.value === 'shape') return ink.shapeStyle
  return inkTool.value ? ink[inkTool.value] : null
})

const palette = computed(() =>
  (inkTool.value ? INK_COLORS[inkTool.value === 'shape' ? 'pen' : inkTool.value] : []).map(
    ({ id, color }) => ({
      color,
      label: t(`ink.color_${id}`),
    }),
  ),
)

const color = computed({
  get: () => settings.value?.color ?? '#000000',
  set: (value: string) => {
    if (settings.value) settings.value.color = value.toLowerCase()
  },
})

const range = computed(() =>
  inkTool.value === 'shape' ? SHAPE_WIDTHS : WIDTHS[inkTool.value ?? 'eraser'],
)
const width = computed({
  get: () => settings.value?.width ?? ink.eraserSize,
  set: (value: number) => {
    if (settings.value) settings.value.width = value
    else ink.eraserSize = value
  },
})

/** The options title names the eraser in use, not just "Eraser". */
const title = computed(() => {
  if (ink.tool === 'eraser') return eraser.value.label
  return ink.tool === 'shape' ? shape.value.label : t(`ink.tool_${ink.tool}`)
})

function setVariant(tool: Tool, mode: string): void {
  if (tool === 'shape') ink.shape = mode as ShapeKind
  else if (tool === 'lasso') ink.lassoMode = mode as LassoMode
  else ink.eraserMode = mode as EraserMode
}

/** A selection of highlighter ink only is recolored from the highlighter colors. */
const selectionPalette = computed(() => {
  const marker =
    selection.objects.length > 0 &&
    selection.objects.every((s) => s.type === 'stroke' && s.tool === 'highlighter')
  return INK_COLORS[marker ? 'highlighter' : 'pen'].map(({ id, color }) => ({
    color,
    label: t(`ink.color_${id}`),
  }))
})

/** The color the whole selection has, or none marked when it has several. */
const selectionColor = computed({
  get: () => {
    const colors = new Set(
      selection.objects.flatMap((s) =>
        s.type === 'crop' || s.type === 'markdown' || s.type === 'image'
          ? []
          : [s.color.slice(0, 7).toLowerCase()],
      ),
    )
    return colors.size === 1 ? [...colors][0]! : ''
  },
  set: (value: string) => selection.recolor(value),
})

/** Stacking order of the selection. */
const layerButtons = computed(() => [
  { move: 'front' as const, label: t('ink.layerFront'), icon: ArrowUpToLine },
  {
    move: 'forward' as const,
    label: t('ink.layerForward'),
    icon: ArrowUp,
    shortcut: SHORTCUTS.layerForward,
  },
  {
    move: 'backward' as const,
    label: t('ink.layerBackward'),
    icon: ArrowDown,
    shortcut: SHORTCUTS.layerBackward,
  },
  { move: 'back' as const, label: t('ink.layerBack'), icon: ArrowDownToLine },
])

// ---------------------------------------------------------------------------------------------
// Text

/** Text controls act on the text tool's defaults, the text being typed and the selected text. */
const showText = computed(
  () =>
    ink.tool === 'text' ||
    ((ink.tool === 'lasso' || ink.tool === 'move') && selection.texts.length > 0),
)

/** What the controls show: the selected text when there is one, else the defaults. */
const textView = computed(() => {
  const first =
    ink.tool === 'lasso' || ink.tool === 'move' || textEdit.draft === null
      ? selection.texts[0]
      : undefined
  return first ?? ink.textStyle
})

const fontOptions = computed(() =>
  TEXT_FONTS.map((font) => ({ value: font, label: t(`ink.font_${font}`) })),
)
const sizeOptions = computed(() => {
  const sizes = new Set<number>([...TEXT_SIZE_PRESETS, textView.value.size])
  return [...sizes]
    .sort((a, b) => a - b)
    .map((size) => ({ value: String(size), label: `${size} pt` }))
})

function setText(patch: { font?: TextFont; size?: number; color?: string }): void {
  if (ink.tool === 'text') Object.assign(ink.textStyle, patch)
  if (textEdit.draft) textEdit.update(patch)
  else if (selection.texts.length > 0) selection.restyleText(patch)
}

const textFont = computed({
  get: () => textView.value.font,
  set: (font: TextFont) => setText({ font }),
})
const textSize = computed({
  get: () => String(textView.value.size),
  set: (size: string) => setText({ size: Number(size) }),
})
const textColor = computed({
  get: () => textView.value.color,
  set: (color: string) => setText({ color: color.toLowerCase() }),
})
const textPalette = computed(() =>
  INK_COLORS.pen.map(({ id, color }) => ({ color, label: t(`ink.color_${id}`) })),
)

const eraserSizes = computed(() =>
  WIDTHS.eraser.presets.map(({ id, width }) => ({ value: width, label: t(`ink.width_${id}`) })),
)
</script>

<template>
  <Toolbar :label="t('ink.toolbar')" class="ink-toolbar" data-testid="ink-toolbar">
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
    <template v-if="showText">
      <ToolSeparator />
      <Select v-model="textFont" :options="fontOptions" :label="t('ink.textFont')" />
      <Select v-model="textSize" :options="sizeOptions" :label="t('ink.textSize')" />
      <ColorSwatchGroup
        v-if="ink.tool === 'text'"
        v-model="textColor"
        class="ink-toolbar__quick"
        :options="textPalette.slice(0, 3)"
        :label="t('ink.color')"
        size="sm"
      />
    </template>
    <template v-if="ink.tool === 'block'">
      <ToolSeparator />
      <span class="ink-toolbar__hint" role="status" data-testid="block-hint">
        {{ t('ink.blockHint') }}
      </span>
      <IconButton
        size="sm"
        :label="t('ink.formula')"
        :shortcut="SHORTCUTS.formula"
        data-testid="insert-formula"
        @click="markdownEdit.insertFormula()"
      >
        <Sigma />
      </IconButton>
    </template>
    <template v-if="ink.tool === 'crop'">
      <ToolSeparator />
      <span class="ink-toolbar__hint" role="status" data-testid="crop-hint">
        {{ selection.canPaste ? t('ink.cropReady') : t('ink.cropHint') }}
      </span>
      <IconButton
        size="sm"
        :label="t('ink.paste')"
        :shortcut="SHORTCUTS.paste"
        :disabled="!selection.canPaste"
        @click="selection.paste()"
      >
        <ClipboardPaste />
      </IconButton>
    </template>
    <template v-if="ink.tool === 'lasso' || ink.tool === 'move'">
      <template v-if="selection.hasSelection">
        <ToolSeparator />
        <ColorSwatchGroup
          v-model="selectionColor"
          :options="selectionPalette"
          :label="t('ink.selectionColor')"
          size="sm"
        />
        <template v-if="selection.images.length > 0">
          <IconButton
            size="sm"
            :label="t('ink.rotateImageLeft')"
            data-testid="rotate-image-left"
            @click="selection.rotateImages(-90)"
          >
            <RotateCcw />
          </IconButton>
          <IconButton
            size="sm"
            :label="t('ink.rotateImageRight')"
            data-testid="rotate-image-right"
            @click="selection.rotateImages(90)"
          >
            <RotateCw />
          </IconButton>
        </template>
        <IconButton
          v-if="selection.blocks.length > 0"
          size="sm"
          :label="t('ink.blockBorder')"
          data-testid="toggle-block-border"
          @click="selection.toggleBlockBorder()"
        >
          <Frame />
        </IconButton>
      </template>
      <template v-if="selection.hasSelection">
        <ToolSeparator />
        <IconButton
          v-for="layer in layerButtons"
          :key="layer.move"
          size="sm"
          :label="layer.label"
          :shortcut="layer.shortcut"
          :data-testid="`layer-${layer.move}`"
          @click="selection.reorder(layer.move)"
        >
          <component :is="layer.icon" />
        </IconButton>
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
          :disabled="
            ink.tool === 'hand' ||
            ink.tool === 'lasso' ||
            ink.tool === 'move' ||
            ink.tool === 'crop' ||
            ink.tool === 'block'
          "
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

      <fieldset v-if="ink.tool === 'text'" class="ink-options__group">
        <legend>{{ t('ink.color') }}</legend>
        <ColorSwatchGroup v-model="textColor" :options="textPalette" :label="t('ink.color')" />
        <div class="ink-options__row">
          <span aria-hidden="true">{{ t('ink.customColor') }}</span>
          <ColorInput v-model="textColor" :label="t('ink.customColor')" />
        </div>
      </fieldset>

      <fieldset v-else class="ink-options__group">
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

.ink-toolbar__hint {
  padding: 0 var(--space-2);
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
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
/* Unscoped: the selects set their own width and sit in the toolbar's roving focus. */
.ink-toolbar .select {
  min-width: 0;
  font-size: var(--text-sm);
}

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
