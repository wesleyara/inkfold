<script setup lang="ts">
/**
 * The layers of the current page, the top one first. Picking a row makes it the layer drawn on;
 * each row shows, hides and locks its layer, and the buttons below act on the active one.
 */
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PageLayer } from '@shared/notebook'
import { layerNumber, pageLayers } from '@shared/page-layers'
import { IconButton } from '@/components/ui'
import { useLayerCommands } from '@/composables/useLayerCommands'
import { useNotebookStore } from '@/stores/notebook'

const { t } = useI18n()
const notebook = useNotebookStore()
const commands = useLayerCommands()

const page = computed(() => notebook.board?.pages[notebook.currentPageIndex])
const layers = computed(() => (page.value ? [...pageLayers(page.value)].reverse() : []))
const active = computed(() => (page.value ? notebook.activeLayer(page.value.id) : null))
/** Position of the active layer in the list, 0 being the top. */
const index = computed(() => layers.value.findIndex((l) => l.id === active.value?.id))

const label = (layer: PageLayer): string =>
  layer.name ?? t('pageLayers.name', { n: layerNumber(layer) })

const renaming = ref<string | null>(null)
const draft = ref('')
const field = ref<HTMLInputElement[]>([])

async function startRename(layer: PageLayer): Promise<void> {
  renaming.value = layer.id
  draft.value = label(layer)
  await nextTick()
  field.value[0]?.select()
}

function finishRename(layer: PageLayer): void {
  if (renaming.value !== layer.id || !page.value) return
  renaming.value = null
  // Leaving the default label as it is keeps it translated.
  if (draft.value !== label(layer)) commands.rename(page.value.id, layer.id, draft.value)
}

watch(
  () => page.value?.id,
  () => (renaming.value = null),
)
</script>

<template>
  <aside v-if="page" class="layers" :aria-label="t('pageLayers.title')" data-testid="layers-panel">
    <h2 class="layers__title">{{ t('pageLayers.title') }}</h2>
    <ul class="layers__list">
      <li
        v-for="layer in layers"
        :key="layer.id"
        class="layers__row"
        :class="{ 'layers__row--active': layer.id === active?.id }"
        data-testid="layer-row"
      >
        <IconButton
          size="sm"
          :label="t(layer.hidden ? 'pageLayers.show' : 'pageLayers.hide')"
          data-testid="layer-visibility"
          @click="commands.toggle(page.id, layer.id, 'hidden')"
        >
          <EyeOff v-if="layer.hidden" />
          <Eye v-else />
        </IconButton>
        <input
          v-if="renaming === layer.id"
          ref="field"
          v-model="draft"
          class="layers__input"
          :aria-label="t('pageLayers.rename')"
          @keydown.enter.prevent="finishRename(layer)"
          @keydown.esc.prevent.stop="renaming = null"
          @blur="finishRename(layer)"
        />
        <button
          v-else
          type="button"
          class="layers__name"
          :class="{ 'layers__name--hidden': layer.hidden }"
          :aria-pressed="layer.id === active?.id"
          @click="commands.select(page.id, layer.id)"
          @dblclick="startRename(layer)"
        >
          {{ label(layer) }}
        </button>
        <IconButton
          size="sm"
          :label="t(layer.locked ? 'pageLayers.unlock' : 'pageLayers.lock')"
          :pressed="layer.locked === true"
          data-testid="layer-lock"
          @click="commands.toggle(page.id, layer.id, 'locked')"
        >
          <Lock v-if="layer.locked" />
          <LockOpen v-else />
        </IconButton>
      </li>
    </ul>
    <div class="layers__actions">
      <IconButton size="sm" :label="t('pageLayers.add')" @click="commands.add(page.id)">
        <Plus />
      </IconButton>
      <IconButton
        size="sm"
        :label="t('pageLayers.moveUp')"
        :disabled="index <= 0"
        @click="active && commands.move(page.id, active.id, 1)"
      >
        <ChevronUp />
      </IconButton>
      <IconButton
        size="sm"
        :label="t('pageLayers.moveDown')"
        :disabled="index >= layers.length - 1"
        @click="active && commands.move(page.id, active.id, -1)"
      >
        <ChevronDown />
      </IconButton>
      <IconButton size="sm" :label="t('pageLayers.rename')" @click="active && startRename(active)">
        <Pencil />
      </IconButton>
      <IconButton
        size="sm"
        :label="t('pageLayers.delete')"
        :disabled="layers.length < 2 || active?.locked === true"
        @click="active && commands.remove(page.id, active.id)"
      >
        <Trash2 />
      </IconButton>
    </div>
  </aside>
</template>

<style scoped>
.layers {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 13rem;
  min-height: 0;
  border-left: 1px solid var(--color-border);
  background: var(--color-bg);
}

.layers__title {
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.layers__list {
  flex: 1;
  margin: 0;
  padding: 0 var(--space-1);
  overflow-y: auto;
  list-style: none;
}

.layers__row {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) 0;
  border-radius: var(--radius);
}

.layers__row--active {
  background: var(--color-accent-subtle);
}

.layers__name,
.layers__input {
  flex: 1;
  min-width: 0;
  height: var(--control-sm);
  padding: 0 var(--space-1-5);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text);
  font-size: var(--text-md);
  text-align: left;
}

.layers__name {
  overflow: hidden;
  cursor: pointer;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.layers__name--hidden {
  color: var(--color-text-muted);
}

.layers__input {
  border-color: var(--color-accent);
  background: var(--color-bg-elevated);
}

.layers__actions {
  display: flex;
  justify-content: space-between;
  padding: var(--space-2);
  border-top: 1px solid var(--color-border);
}
</style>
