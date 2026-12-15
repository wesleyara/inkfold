<script setup lang="ts">
/**
 * Export dialog: which pages, with or without annotations, then where to save. The PDF is built
 * page by page with a progress bar and can be cancelled until the file starts being written.
 */
import { computed, getCurrentInstance, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { parsePageRange } from '@shared/page-range'
import { rasterizePicture } from '@/lib/image-raster'
import { ExportError, exportPdf, picturedSources, type ExportProgress } from '@shared/pdf-export'
import { Button, Dialog, Input } from '@/components/ui'
import { markdownRenderer } from '@/lib/markdown/export'
import { createSourceRasterizer } from '@/lib/source-raster'
import { useNotebookStore } from '@/stores/notebook'

const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const notebook = useNotebookStore()
const appContext = getCurrentInstance()!.appContext

const scope = ref<'all' | 'range'>('all')
const rangeText = ref('')
const annotations = ref(true)
const hiddenLayers = ref(false)
/** The option only shows when there is something hidden to include. */
const hasHiddenLayers = computed(
  () => notebook.board?.pages.some((p) => p.layers?.some((l) => l.hidden)) ?? false,
)
const busy = ref(false)
/** The bytes are on their way to disk; too late to cancel. */
const writing = ref(false)
const progress = ref<ExportProgress | null>(null)
const savedTo = ref<string | null>(null)
const failure = ref<string | null>(null)
/** The export in progress; a new one, or closing the dialog, aborts it. */
let controller: AbortController | null = null

const pageCount = computed(() => notebook.board?.pages.length ?? 0)
const range = computed(() => parsePageRange(rangeText.value, pageCount.value))
const rangeMessage = computed(() => {
  if (range.value.ok) return undefined
  const { code, part } = range.value.error
  const params = { part, count: pageCount.value }
  if (code === 'out-of-range') return t('export.rangeOutOfRange', params)
  if (code === 'reversed') return t('import.rangeReversed', params)
  return t('import.rangeSyntax')
})
/** Pages the dialog will export, in notebook order. */
const chosenPages = computed(() => {
  const pages = notebook.board?.pages ?? []
  if (scope.value === 'all') return pages
  return range.value.ok ? range.value.pages.flatMap((n) => pages[n - 1] ?? []) : []
})
/** Sources that cannot be copied: their pages go out as pictures. */
const pictured = ref<string[]>([])
let checking = 0
watch([open, chosenPages], async ([isOpen, pages]) => {
  const run = ++checking
  const board = notebook.board
  if (!isOpen || !board) {
    pictured.value = []
    return
  }
  const names = await picturedSources(board, notebook.sources, pages).catch(() => [])
  if (run === checking) pictured.value = names
})
const selected = computed(() => {
  if (scope.value === 'all') return pageCount.value
  return range.value.ok ? range.value.pages.length : 0
})

const done = computed(() => (progress.value?.stage === 'pages' ? progress.value.done : undefined))
const progressText = computed(() => {
  const now = progress.value
  if (writing.value || now?.stage === 'saving') return t('export.saving')
  return t('export.progress', { current: now?.done ?? 0, total: now?.total ?? selected.value })
})

function cancel(): void {
  controller?.abort()
  controller = null
  busy.value = false
  writing.value = false
  progress.value = null
}

/** The notebook's file with a `.pdf` extension, or the default name for an unsaved notebook. */
const suggestedPath = (): string =>
  notebook.path
    ? notebook.path.replace(/\.inkfold$/i, '') + '.pdf'
    : `${t('notebook.defaultFileName')}.pdf`

/** Linux save dialogs do not add the extension from the filter. */
const withExtension = (path: string): string => (/\.pdf$/i.test(path) ? path : `${path}.pdf`)

function describe(error: unknown): string {
  if (error instanceof ExportError && error.code === 'protected') {
    return t('export.errorProtected', { name: error.source })
  }
  if (error instanceof ExportError && error.code === 'source') {
    return t('export.errorSource', { name: error.source })
  }
  return t('export.failed', { message: error instanceof Error ? error.message : String(error) })
}

async function confirm(): Promise<void> {
  const board = notebook.board
  if (!board || busy.value) return
  const run = new AbortController()
  controller = run
  busy.value = true
  failure.value = null
  savedTo.value = null
  // Pages, objects and strokes are replaced on edit, never mutated: copying the lists is enough
  // to export the notebook as it is now.
  const raw = toRaw(board)
  const snapshot = {
    ...raw,
    sources: [...toRaw(raw.sources)],
    pages: toRaw(raw.pages).map((page) => toRaw(page)),
    objects: toRaw(raw.objects).map((object) => toRaw(object)),
  }
  const pages = scope.value === 'range' && range.value.ok ? range.value.pages : null
  try {
    const chosen = await window.api.saveFileDialog({
      defaultPath: suggestedPath(),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (!chosen || run.signal.aborted) return
    const bytes = await exportPdf({
      board: snapshot,
      sources: notebook.sources,
      assets: notebook.assets,
      rasterize: rasterizePicture,
      options: {
        pages,
        annotations: annotations.value,
        ...(hiddenLayers.value ? { hiddenLayers: true } : {}),
      },
      signal: run.signal,
      rasterizer: createSourceRasterizer(notebook.sources),
      markdown: snapshot.objects.some((o) => o.type === 'markdown')
        ? markdownRenderer(appContext)
        : undefined,
      onProgress: (value) => {
        if (!run.signal.aborted) progress.value = value
      },
    })
    writing.value = true
    const path = withExtension(chosen)
    await window.api.writeFile(path, bytes)
    if (!run.signal.aborted) savedTo.value = path
  } catch (error) {
    if (!run.signal.aborted) {
      console.error('Could not export the PDF', error)
      failure.value = describe(error)
    }
  } finally {
    if (controller === run) {
      controller = null
      busy.value = false
      writing.value = false
      progress.value = null
    }
  }
}

watch(open, (isOpen) => {
  cancel()
  if (!isOpen) return
  scope.value = 'all'
  rangeText.value = ''
  annotations.value = true
  hiddenLayers.value = false
  savedTo.value = null
  failure.value = null
})

onBeforeUnmount(cancel)
</script>

<template>
  <Dialog v-model:open="open" :title="t('export.title')" :close-label="t('common.close')">
    <div class="export" data-testid="export-dialog">
      <p v-if="savedTo" class="export__done" role="status">
        {{ t('export.done', { path: savedTo }) }}
      </p>

      <div v-else-if="busy && progress" class="export__progress">
        <progress :value="done" :max="progress.total" :aria-label="t('export.title')" />
        <p role="status">{{ progressText }}</p>
      </div>

      <template v-else>
        <fieldset class="export__group">
          <legend>{{ t('export.pages') }}</legend>
          <label>
            <input v-model="scope" type="radio" name="export-scope" value="all" />
            {{ t('export.scope_all') }}
          </label>
          <label>
            <input v-model="scope" type="radio" name="export-scope" value="range" />
            {{ t('export.scope_range') }}
          </label>
          <Input
            v-if="scope === 'range'"
            v-model="rangeText"
            :aria-label="t('import.range')"
            :placeholder="t('import.rangePlaceholder')"
            :error="rangeMessage"
            :hint="t('import.selectedOf', { selected, count: pageCount })"
          />
        </fieldset>

        <label class="export__check">
          <input v-model="annotations" type="checkbox" />
          {{ t('export.annotations') }}
        </label>

        <label v-if="hasHiddenLayers" class="export__check">
          <input v-model="hiddenLayers" type="checkbox" />
          {{ t('export.hiddenLayers') }}
        </label>

        <p v-if="pictured.length > 0" class="export__note" role="status">
          {{ t('export.pictured', { names: pictured.join(', ') }) }}
        </p>

        <p v-if="failure" class="export__failed" role="alert">{{ failure }}</p>
      </template>
    </div>

    <template #footer>
      <Button v-if="savedTo" @click="open = false">{{ t('common.close') }}</Button>
      <template v-else-if="busy && progress">
        <Button variant="ghost" :disabled="writing" @click="cancel">{{
          t('common.cancel')
        }}</Button>
      </template>
      <template v-else>
        <Button variant="ghost" @click="open = false">{{ t('common.cancel') }}</Button>
        <Button :disabled="selected === 0" :loading="busy" @click="confirm">
          {{ t('export.confirm', selected) }}
        </Button>
      </template>
    </template>
  </Dialog>
</template>

<style scoped>
.export {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.export__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  border: 0;
}

.export__group legend {
  margin-bottom: var(--space-1-5);
  font-weight: var(--weight-medium);
}

.export__group label,
.export__check {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1-5);
  cursor: pointer;
}

.export__progress {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.export__progress progress {
  width: 100%;
  accent-color: var(--color-accent);
}

.export__done {
  overflow-wrap: anywhere;
}

.export__note {
  color: var(--color-text-muted);
}

.export__failed {
  color: var(--color-error);
}
</style>
