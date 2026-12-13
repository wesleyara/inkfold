<script setup lang="ts">
/**
 * Open notebook screen: file actions and save status on top, the thumbnail strip and the page
 * viewer below. Editing tools land in their own cards.
 */
import {
  ArrowLeft,
  FilePlus,
  FilePlus2,
  FileOutput,
  PanelLeft,
  Redo2,
  Save,
  SlidersHorizontal,
  Undo2,
} from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PAGE_TEMPLATES } from '@shared/page-template'
import {
  Button,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  IconButton,
} from '@/components/ui'
import { provideViewerContext } from '@/composables/useViewerContext'
import { useNotebookStore } from '@/stores/notebook'
import { useRecentsStore } from '@/stores/recents'
import { useViewerStore } from '@/stores/viewer'
import AddBlankPageDialog from './AddBlankPageDialog.vue'
import ExportPdfDialog from './ExportPdfDialog.vue'
import ImportPdfDialog, { type IncomingPdf } from './ImportPdfDialog.vue'
import OpenErrorAlert from './OpenErrorAlert.vue'
import PageViewer from './PageViewer.vue'
import PreferencesButton from './PreferencesButton.vue'
import ThumbnailStrip from './ThumbnailStrip.vue'

const { t } = useI18n()
const notebook = useNotebookStore()
const recents = useRecentsStore()

async function removeRecent(path: string): Promise<void> {
  notebook.clearOpenError()
  await recents.remove(path)
}
const viewer = useViewerStore()
provideViewerContext()

const title = computed(() => notebook.name ?? t('notebook.untitled'))
const pageCount = computed(() => notebook.board?.pages.length ?? 0)

const STATUS_KEYS = {
  saved: 'notebook.statusSaved',
  dirty: 'notebook.statusDirty',
  saving: 'notebook.statusSaving',
  error: 'notebook.statusError',
} as const

const blankOpen = ref(false)
const importOpen = ref(false)
const exportOpen = ref(false)
const incoming = ref<IncomingPdf[]>([])
/** Files are being dragged over the window. */
const dragging = ref(false)
let dragDepth = 0

/** Opens the import dialog (if needed) with these PDFs. Set `open` first: it watches `incoming`. */
function handOver(files: IncomingPdf[]): void {
  importOpen.value = true
  incoming.value = files
}

async function readPath(path: string): Promise<IncomingPdf> {
  const name = path.split(/[\\/]/).pop() ?? path
  // An unreadable file becomes an empty PDF, which the dialog reports like any invalid one.
  return { name, bytes: await window.api.readFile(path).catch(() => new Uint8Array()) }
}

async function pickPdfs(): Promise<void> {
  const paths = await window.api.openPdfsDialog()
  if (paths.length > 0) handOver(await Promise.all(paths.map(readPath)))
}

const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false

function onDragEnter(event: DragEvent): void {
  if (!hasFiles(event)) return
  dragDepth += 1
  dragging.value = true
}

function onDragLeave(): void {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}

async function onDrop(event: DragEvent): Promise<void> {
  dragDepth = 0
  dragging.value = false
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length === 0) return
  handOver(
    await Promise.all(
      files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
    ),
  )
}

const saveOptions = (): { defaultName: string } => ({
  defaultName: t('notebook.defaultFileName'),
})
</script>

<template>
  <div
    class="notebook"
    @dragenter="onDragEnter"
    @dragover.prevent
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <header class="notebook__bar">
      <IconButton :label="t('notebook.close')" @click="notebook.close()">
        <ArrowLeft />
      </IconButton>
      <IconButton
        :label="t('viewer.thumbnails')"
        :pressed="viewer.thumbnailsOpen"
        data-testid="toggle-thumbnails"
        @click="viewer.thumbnailsOpen = !viewer.thumbnailsOpen"
      >
        <PanelLeft />
      </IconButton>
      <h1 class="notebook__title">{{ title }}</h1>
      <span
        class="notebook__status"
        :class="`notebook__status--${notebook.saveState}`"
        role="status"
        data-testid="save-status"
      >
        {{ t(STATUS_KEYS[notebook.saveState]) }}
      </span>
      <span class="notebook__count" data-testid="page-count">
        {{ t('notebook.pageCount', pageCount) }}
      </span>
      <div class="notebook__actions">
        <IconButton
          :label="t('common.undo')"
          shortcut="Mod+Z"
          :disabled="!notebook.canUndo"
          @click="notebook.undo()"
        >
          <Undo2 />
        </IconButton>
        <IconButton
          :label="t('common.redo')"
          shortcut="Mod+Shift+Z"
          :disabled="!notebook.canRedo"
          @click="notebook.redo()"
        >
          <Redo2 />
        </IconButton>
        <DropdownMenu align="end">
          <template #trigger>
            <Button size="sm" variant="ghost" data-testid="add-page-menu">
              <template #icon><FilePlus aria-hidden="true" /></template>
              {{ t('blank.action') }}
            </Button>
          </template>
          <DropdownMenuItem shortcut="Mod+Shift+N" @select="notebook.addBlankPageQuick()">
            {{ t('blank.addAnother') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            v-for="template in PAGE_TEMPLATES"
            :key="template"
            @select="notebook.addBlankPageQuick(template)"
          >
            {{ t(`blank.template_${template}`) }}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="blankOpen = true">
            <template #icon><SlidersHorizontal aria-hidden="true" /></template>
            {{ t('blank.options') }}
          </DropdownMenuItem>
        </DropdownMenu>
        <Button size="sm" variant="ghost" @click="pickPdfs">
          <template #icon><FilePlus2 aria-hidden="true" /></template>
          {{ t('import.action') }}
        </Button>
        <Button size="sm" variant="ghost" :disabled="pageCount === 0" @click="exportOpen = true">
          <template #icon><FileOutput aria-hidden="true" /></template>
          {{ t('export.action') }}
        </Button>
        <Button
          size="sm"
          :loading="notebook.saveState === 'saving'"
          @click="notebook.save(saveOptions())"
        >
          <template #icon><Save aria-hidden="true" /></template>
          {{ t('notebook.save') }}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          @click="notebook.save({ ...saveOptions(), saveAs: true })"
        >
          {{ t('notebook.saveAs') }}
        </Button>
        <PreferencesButton />
      </div>
    </header>

    <!-- A file opened from the system can fail while another notebook is open. -->
    <OpenErrorAlert
      v-if="notebook.openError"
      class="notebook__open-error"
      :error="notebook.openError"
      @dismiss="notebook.clearOpenError()"
      @remove="removeRecent"
    />

    <p v-if="notebook.saveError" class="notebook__error" role="alert">
      {{ t('errors.saveFailed', { message: notebook.saveError }) }}
    </p>

    <div class="notebook__body">
      <ThumbnailStrip v-if="viewer.thumbnailsOpen && pageCount > 0" />
      <PageViewer v-if="pageCount > 0" />
      <main v-else class="notebook__empty">
        <p>{{ t('notebook.noPages') }}</p>
      </main>
    </div>

    <AddBlankPageDialog v-model:open="blankOpen" />
    <ExportPdfDialog v-model:open="exportOpen" />
    <ImportPdfDialog v-model:open="importOpen" :incoming="incoming" @pick="pickPdfs" />

    <div v-if="dragging" class="notebook__drop" aria-hidden="true">{{ t('import.dropHint') }}</div>
  </div>
</template>

<style scoped>
.notebook {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.notebook__bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 2.75rem;
  padding: 0 var(--space-3);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.notebook__title {
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notebook__status {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
}

.notebook__status--error {
  color: var(--color-error);
}

.notebook__actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin-left: auto;
}

.notebook__error {
  padding: var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--color-error);
  color: var(--color-error);
  font-size: var(--text-base);
}

.notebook__open-error {
  margin: var(--space-2) var(--space-3);
}

.notebook__body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.notebook__empty {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  background: var(--color-canvas);
  color: var(--color-text-muted);
  font-size: var(--text-lg);
}

.notebook__drop {
  position: absolute;
  inset: var(--space-2);
  z-index: var(--z-popover);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px dashed var(--color-accent);
  border-radius: var(--radius);
  background: var(--color-accent-subtle);
  color: var(--color-accent);
  font-size: var(--text-lg);
  pointer-events: none;
}

.notebook__count {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
}
</style>
