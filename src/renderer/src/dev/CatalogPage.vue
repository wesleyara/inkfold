<script setup lang="ts">
/**
 * Dev-only design system catalog (open with `#/catalog` while running `pnpm dev`).
 * Not shipped in production builds and intentionally not translated.
 */
import {
  Copy,
  Eraser,
  FilePlus2,
  Highlighter,
  Lasso,
  Moon,
  MoreHorizontal,
  PenLine,
  Redo2,
  RotateCw,
  Search,
  Shapes,
  Sun,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
} from 'lucide-vue-next'
import { ref } from 'vue'
import {
  Button,
  ColorInput,
  ColorSwatchGroup,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  Dialog,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  IconButton,
  Input,
  Kbd,
  Popover,
  Slider,
  Select,
  SizePresetGroup,
  Tabs,
  Toggle,
  ToolGroup,
  Toolbar,
  ToolSeparator,
  Tooltip,
} from '@/components/ui'
import { useTheme } from '@/composables/useTheme'

const { theme, toggle } = useTheme()

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text'
const tool = ref<Tool>('pen')
const size = ref(16)
const sizes = [
  { value: 8, label: 'Fine' },
  { value: 16, label: 'Medium' },
  { value: 32, label: 'Bold' },
]
const tools = [
  { value: 'pen' as const, label: 'Pen', icon: PenLine, shortcut: 'P' },
  { value: 'highlighter' as const, label: 'Highlighter', icon: Highlighter, shortcut: 'H' },
  {
    value: 'eraser' as const,
    label: 'Eraser',
    icon: Eraser,
    shortcut: 'E',
    variants: {
      label: 'Eraser type',
      selected: 'area',
      options: [
        { value: 'area', label: 'Standard eraser', icon: Eraser },
        { value: 'stroke', label: 'Stroke eraser', icon: Eraser },
      ],
    },
  },
  { value: 'lasso' as const, label: 'Lasso', icon: Lasso, shortcut: 'L' },
  { value: 'shape' as const, label: 'Shapes', icon: Shapes, shortcut: 'S' },
  { value: 'text' as const, label: 'Text', icon: Type, shortcut: 'T' },
]

const inkColors = [
  { color: '#1d2330', label: 'Graphite' },
  { color: '#2c55c9', label: 'Cobalt' },
  { color: '#c0392b', label: 'Vermilion' },
  { color: '#1f7a3a', label: 'Green' },
  { color: '#7a3fb0', label: 'Violet' },
  { color: '#ffffff', label: 'White' },
]
const highlightColors = [
  { color: '#ffe066', label: 'Yellow' },
  { color: '#a3e3a0', label: 'Green' },
  { color: '#9cd3ff', label: 'Blue' },
  { color: '#ffb3c7', label: 'Pink' },
  { color: '#ffc58a', label: 'Orange' },
]
const ink = ref('#2c55c9')
const highlight = ref('#ffe066')
const width = ref(2.5)
const opacity = ref(40)

const tab = ref<'pdf' | 'blank' | 'markdown'>('pdf')
const choice = ref<'fine' | 'medium' | 'bold'>('medium')
const choices = [
  { value: 'fine' as const, label: 'Fine' },
  { value: 'medium' as const, label: 'Medium' },
  { value: 'bold' as const, label: 'Bold' },
]
const tabs = [
  { value: 'pdf' as const, label: 'From PDF' },
  { value: 'blank' as const, label: 'Blank page' },
  { value: 'markdown' as const, label: 'Markdown', disabled: true },
]

const grid = ref(true)
const snap = ref(false)
const query = ref('')
const title = ref('Constitutional law, chapter 3')
const dialogOpen = ref(false)

const tokens = [
  'bg',
  'bg-elevated',
  'bg-muted',
  'canvas',
  'border',
  'border-strong',
  'text',
  'text-muted',
  'accent',
  'accent-subtle',
  'success',
  'warning',
  'error',
]
</script>

<template>
  <div class="catalog">
    <header class="catalog__header">
      <div>
        <h1>Inkfold design system</h1>
        <p class="catalog__lead">Tokens and base components. Dev-only page.</p>
      </div>
      <IconButton
        :label="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        variant="secondary"
        shortcut="Mod+Shift+L"
        @click="toggle"
      >
        <Sun v-if="theme === 'dark'" />
        <Moon v-else />
      </IconButton>
    </header>

    <section class="section">
      <h2>Color</h2>
      <div class="tokens">
        <div v-for="token in tokens" :key="token" class="token">
          <span class="token__chip" :style="{ background: `var(--color-${token})` }" />
          <code>--color-{{ token }}</code>
        </div>
      </div>
    </section>

    <section class="section">
      <h2>Typography</h2>
      <div class="type">
        <p class="type__display">Archivo 34 · Annotate anything</p>
        <p class="type__title">Archivo 20 · Import pages</p>
        <p class="type__body">
          IBM Plex Sans 14 · Select the pages you want to bring into this notebook. You can reorder
          them later from the thumbnails panel.
        </p>
        <p class="type__ui">IBM Plex Sans 13 · Default UI text, menus and buttons</p>
        <p class="type__mono">JetBrains Mono 12 · 00:42:17 · page 12 / 148 · 125%</p>
      </div>
    </section>

    <section class="section">
      <h2>Buttons</h2>
      <div class="row">
        <Button variant="primary">Import PDF</Button>
        <Button>Cancel</Button>
        <Button variant="ghost">Skip</Button>
        <Button variant="danger">Delete page</Button>
        <Button variant="primary" loading>Exporting</Button>
        <Button disabled>Disabled</Button>
      </div>
      <div class="row">
        <Button variant="primary" size="sm">
          <template #icon><FilePlus2 /></template>
          New notebook
        </Button>
        <Button size="lg">
          <template #icon><Copy /></template>
          Duplicate
        </Button>
      </div>
      <div class="row">
        <IconButton label="Undo" shortcut="Mod+Z"><Undo2 /></IconButton>
        <IconButton label="Redo" shortcut="Mod+Shift+Z"><Redo2 /></IconButton>
        <IconButton label="Rotate page" variant="secondary"><RotateCw /></IconButton>
        <IconButton label="Zoom in" shortcut="Mod++" size="sm"><ZoomIn /></IconButton>
        <IconButton label="Delete" disabled><Trash2 /></IconButton>
      </div>
    </section>

    <section class="section">
      <h2>Toolbar</h2>
      <div class="row">
        <Toolbar label="Drawing tools">
          <ToolGroup v-model="tool" :items="tools" />
          <ToolSeparator />
          <SizePresetGroup v-model="size" :options="sizes" label="Size" :max="60" />
          <ToolSeparator />
          <IconButton label="Undo" shortcut="Mod+Z"><Undo2 /></IconButton>
          <IconButton label="Redo" shortcut="Mod+Shift+Z"><Redo2 /></IconButton>
        </Toolbar>
        <span class="muted"
          >Active: <code>{{ tool }}</code></span
        >
      </div>
      <div class="row">
        <Toolbar label="Vertical tools" orientation="vertical">
          <ToolGroup v-model="tool" :items="tools.slice(0, 3)" tooltip-side="right" />
        </Toolbar>
      </div>
    </section>

    <section class="section">
      <h2>Pen settings</h2>
      <div class="panel">
        <div class="panel__row">
          <span class="panel__label">Ink</span>
          <ColorSwatchGroup v-model="ink" :options="inkColors" label="Ink color" />
          <ColorInput v-model="ink" label="Custom ink color" />
        </div>
        <div class="panel__row">
          <span class="panel__label">Highlighter</span>
          <ColorSwatchGroup
            v-model="highlight"
            :options="highlightColors"
            label="Highlighter color"
            size="sm"
          />
        </div>
        <div class="panel__row">
          <span class="panel__label">Width</span>
          <Slider
            v-model="width"
            label="Stroke width"
            :min="0.5"
            :max="12"
            :step="0.5"
            show-value
            :format-value="(v) => `${v.toFixed(1)} pt`"
          />
        </div>
        <div class="panel__row">
          <span class="panel__label">Opacity</span>
          <Slider v-model="opacity" label="Opacity" show-value :format-value="(v) => `${v}%`" />
        </div>
      </div>
    </section>

    <section class="section">
      <h2>Inputs and toggles</h2>
      <div class="grid2">
        <Input v-model="title" label="Notebook title" hint="Shown in the recent notebooks list." />
        <Input v-model="query" aria-label="Search" placeholder="Search in PDFs" type="search">
          <template #leading><Search /></template>
        </Input>
        <Input model-value="12-4" label="Page range" error="Use a range like 3-12." />
        <Input model-value="" label="Disabled" placeholder="Not available" disabled />
      </div>
      <div class="row">
        <Toggle v-model:pressed="grid">Grid</Toggle>
        <Toggle v-model:pressed="snap" size="sm">Snap</Toggle>
        <Toggle disabled>Disabled</Toggle>
      </div>
    </section>

    <section class="section">
      <h2>Select</h2>
      <Select v-model="choice" :options="choices" label="Width" />
      <Select v-model="choice" :options="choices" label="Width (disabled)" disabled />
    </section>

    <section class="section">
      <h2>Tabs</h2>
      <Tabs v-model="tab" :items="tabs" label="Page source">
        <template #pdf><p class="muted">Pick pages from a PDF file.</p></template>
        <template #blank><p class="muted">Add a blank, lined or grid page.</p></template>
      </Tabs>
    </section>

    <section class="section">
      <h2>Menus, tooltip and dialog</h2>
      <div class="row">
        <Popover label="Popover example">
          <template #trigger>
            <Button>Open popover</Button>
          </template>
          <p>A small panel of settings anchored to its button.</p>
        </Popover>
        <DropdownMenu>
          <template #trigger>
            <Button>
              Page
              <template #trailing><MoreHorizontal /></template>
            </Button>
          </template>
          <DropdownMenuItem shortcut="Mod+D">
            <template #icon><Copy /></template>
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem shortcut="R">
            <template #icon><RotateCw /></template>
            Rotate
          </DropdownMenuItem>
          <DropdownMenuItem disabled>Move to notebook</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem danger shortcut="Delete">
            <template #icon><Trash2 /></template>
            Delete page
          </DropdownMenuItem>
        </DropdownMenu>

        <ContextMenu>
          <template #trigger>
            <div class="context-target" tabindex="0">Right-click this area</div>
          </template>
          <ContextMenuItem shortcut="Mod+C">
            <template #icon><Copy /></template>
            Copy
          </ContextMenuItem>
          <ContextMenuSub label="Insert page">
            <ContextMenuItem>Plain</ContextMenuItem>
            <ContextMenuItem>Grid</ContextMenuItem>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem danger>
            <template #icon><Trash2 /></template>
            Delete
          </ContextMenuItem>
        </ContextMenu>

        <Tooltip content="Export as PDF" shortcut="Mod+Shift+E">
          <Button variant="ghost">Hover me</Button>
        </Tooltip>

        <Dialog
          v-model:open="dialogOpen"
          title="Delete 3 pages?"
          description="Ink and highlights on these pages will be removed."
          close-label="Close"
          size="sm"
        >
          <template #trigger>
            <Button variant="danger">Open dialog</Button>
          </template>
          <p class="muted">You can undo this with <Kbd shortcut="Mod+Z" />.</p>
          <template #footer>
            <Button @click="dialogOpen = false">Cancel</Button>
            <Button variant="danger" @click="dialogOpen = false">Delete</Button>
          </template>
        </Dialog>
      </div>
      <div class="row">
        <Kbd shortcut="Mod+Shift+Z" />
        <Kbd shortcut="Mod+Shift+Z" platform="mac" />
        <Kbd shortcut="Space" />
        <Kbd shortcut="Escape" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.catalog {
  max-width: 64rem;
  margin: 0 auto;
  padding: var(--space-10) var(--space-8) var(--space-12);
}

.catalog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-8);
}

.catalog__header h1 {
  font-size: var(--text-2xl);
}

.catalog__lead {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
}

.section {
  padding: var(--space-6) 0;
  border-top: 1px solid var(--color-border);
}

.section h2 {
  margin-bottom: var(--space-4);
  color: var(--color-text-muted);
  font-family: var(--font-ui);
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.row + .row {
  margin-top: var(--space-4);
}

.grid2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.muted {
  color: var(--color-text-muted);
}

.tokens {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: var(--space-2) var(--space-4);
}

.token {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.token__chip {
  width: 28px;
  height: 28px;
  border-radius: var(--radius);
  box-shadow: inset 0 0 0 1px rgb(127 127 127 / 0.25);
}

.type {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.type__display {
  font-family: var(--font-display);
  font-size: var(--text-3xl);
  font-weight: var(--weight-bold);
  letter-spacing: var(--tracking-display);
  line-height: var(--leading-tight);
}

.type__title {
  font-family: var(--font-display);
  font-size: var(--text-xl);
  font-weight: var(--weight-semibold);
}

.type__body {
  max-width: 40rem;
  font-size: var(--text-base);
}

.type__mono {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 22rem;
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) + 2px);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-md);
}

.panel__row {
  display: grid;
  grid-template-columns: 5.5rem 1fr;
  align-items: center;
  gap: var(--space-3);
}

.panel__label {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.context-target {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14rem;
  height: 4.5rem;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius);
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}
</style>
