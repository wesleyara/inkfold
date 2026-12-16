<script setup lang="ts">
/**
 * Import dialog: pick PDFs, choose pages from their thumbnails (click, shift-click or a range such
 * as `3, 7-9`) and say where in the notebook they go.
 */
import { FileText, FolderOpen, X } from 'lucide-vue-next'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { computed, markRaw, reactive, ref, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatPageRange, parsePageRange, type PageRangeError } from '@shared/page-range'
import { Button, Dialog, Input } from '@/components/ui'
import type { OutlineEntry } from '@shared/outline'
import type { InsertPosition } from '@/lib/import-pages'
import { destroyPdf, loadPdf, PdfLoadError } from '@/lib/pdf'
import { readOutline } from '@/lib/pdf-outline'
import { useNotebookStore } from '@/stores/notebook'
import PdfPageThumb from './PdfPageThumb.vue'

/** A PDF handed to the dialog: where it came from does not matter, only its name and bytes. */
export interface IncomingPdf {
  name: string
  bytes: Uint8Array
}

interface Entry {
  key: number
  name: string
  bytes: Uint8Array
  status: 'loading' | 'ready' | 'password' | 'invalid'
  pageCount: number
  outline: OutlineEntry[]
  selected: number[]
  rangeText: string
  rangeError: PageRangeError | null
  /** Page last clicked, the anchor of a shift-click range. */
  anchor: number | null
}

const props = defineProps<{ incoming: IncomingPdf[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ pick: []; imported: [pages: number] }>()

const { t } = useI18n()
const notebook = useNotebookStore()

const entries = ref<Entry[]>([])
const activeKey = ref<number | null>(null)
const position = ref<InsertPosition>('end')
const importing = ref(false)
const failed = ref(false)
let nextKey = 1
/** Loaded documents by entry key. Kept out of reactive state: pdf.js objects must stay raw. */
const docs = new Map<number, PDFDocumentProxy>()

const hasPages = computed(() => (notebook.board?.pages.length ?? 0) > 0)
const active = computed(() => entries.value.find((e) => e.key === activeKey.value) ?? null)
const broken = computed(() =>
  entries.value.filter((e) => e.status !== 'ready' && e.status !== 'loading'),
)
const total = computed(() => entries.value.reduce((n, e) => n + e.selected.length, 0))
const rangeInvalid = computed(() => entries.value.some((e) => e.rangeError !== null))

async function add(file: IncomingPdf): Promise<void> {
  const entry = reactive<Entry>({
    key: nextKey++,
    name: file.name,
    bytes: file.bytes,
    status: 'loading',
    pageCount: 0,
    outline: [],
    selected: [],
    rangeText: '',
    rangeError: null,
    anchor: null,
  })
  entries.value.push(entry)
  activeKey.value ??= entry.key
  try {
    const doc = await loadPdf(file.bytes)
    if (!entries.value.includes(entry)) return void destroyPdf(doc)
    docs.set(entry.key, doc)
    // Read now, from the whole PDF: a saved notebook keeps only the pages in use.
    entry.outline = markRaw(await readOutline(doc))
    if (!entries.value.includes(entry)) return
    entry.pageCount = doc.numPages
    // A single page PDF is almost always meant in full: preselect it.
    if (doc.numPages === 1) select(entry, [1])
    entry.status = 'ready'
    // Keep the first PDF in front while it loads; move away only from one that failed.
    if (broken.value.some((e) => e.key === activeKey.value)) activeKey.value = entry.key
  } catch (error) {
    entry.status =
      error instanceof PdfLoadError && error.code === 'password' ? 'password' : 'invalid'
    if (activeKey.value === entry.key) activeKey.value = firstReady()?.key ?? entry.key
  }
}

const firstReady = (): Entry | undefined => entries.value.find((e) => e.status === 'ready')

function select(entry: Entry, pages: number[]): void {
  entry.selected = [...new Set(pages)].sort((a, b) => a - b)
  entry.rangeText = formatPageRange(entry.selected)
  entry.rangeError = null
}

function onThumbClick(entry: Entry, page: number, event: MouseEvent): void {
  const current = new Set(entry.selected)
  if (event.shiftKey && entry.anchor !== null) {
    const [from, to] = [Math.min(entry.anchor, page), Math.max(entry.anchor, page)]
    for (let p = from; p <= to; p += 1) current.add(p)
  } else if (current.has(page)) {
    current.delete(page)
  } else {
    current.add(page)
  }
  entry.anchor = page
  select(entry, [...current])
}

function onRangeInput(entry: Entry, text: string): void {
  entry.rangeText = text
  const result = parsePageRange(text, entry.pageCount)
  if (result.ok) {
    entry.selected = result.pages
    entry.rangeError = null
  } else {
    entry.rangeError = result.error
  }
}

function rangeMessage(entry: Entry): string | undefined {
  const error = entry.rangeError
  if (!error) return undefined
  const params = { part: error.part, count: entry.pageCount }
  if (error.code === 'out-of-range') return t('import.rangeOutOfRange', params)
  if (error.code === 'reversed') return t('import.rangeReversed', params)
  return t('import.rangeSyntax')
}

function forget(entry: Entry): void {
  const doc = docs.get(entry.key)
  if (doc) void destroyPdf(doc)
  docs.delete(entry.key)
}

function remove(entry: Entry): void {
  entries.value = entries.value.filter((e) => e !== entry)
  forget(entry)
  if (activeKey.value === entry.key)
    activeKey.value = firstReady()?.key ?? entries.value[0]?.key ?? null
}

function reset(): void {
  for (const entry of entries.value) forget(entry)
  entries.value = []
  activeKey.value = null
  importing.value = false
  failed.value = false
}

async function confirm(): Promise<void> {
  importing.value = true
  failed.value = false
  try {
    const imports = entries.value
      .filter((e) => e.status === 'ready' && e.selected.length > 0)
      .map((e) => ({
        name: e.name,
        bytes: e.bytes,
        pageCount: e.pageCount,
        outline: toRaw(e.outline),
        pages: [...e.selected],
      }))
    const count = imports.reduce((n, i) => n + i.pages.length, 0)
    await notebook.importPdfPages(imports, hasPages.value ? position.value : 'end')
    open.value = false
    emit('imported', count)
  } catch (error) {
    console.error('Could not import the pages', error)
    failed.value = true
    importing.value = false
  }
}

// Files handed over while the dialog is open (the caller sets `incoming` right after opening it).
watch(
  () => props.incoming,
  (files) => {
    if (!open.value) return
    for (const file of files) void add(file)
  },
)

watch(open, (isOpen) => {
  if (isOpen) position.value = hasPages.value ? 'after' : 'end'
  else reset()
})
</script>

<template>
  <Dialog
    v-model:open="open"
    size="lg"
    :title="t('import.title')"
    :description="t('import.description')"
    :close-label="t('common.close')"
  >
    <div class="import" data-testid="import-dialog">
      <div class="import__files">
        <ul class="import__list" :aria-label="t('import.files')">
          <li v-for="entry in entries" :key="entry.key" class="import__file">
            <button
              type="button"
              class="import__chip"
              :class="{ 'import__chip--active': entry.key === activeKey }"
              :aria-pressed="entry.key === activeKey"
              :disabled="entry.status !== 'ready'"
              @click="activeKey = entry.key"
            >
              <FileText aria-hidden="true" />
              <span class="import__name">{{ entry.name }}</span>
              <span v-if="entry.selected.length" class="import__badge">{{
                entry.selected.length
              }}</span>
            </button>
            <button
              type="button"
              class="import__remove"
              :aria-label="t('import.removeFile', { name: entry.name })"
              @click="remove(entry)"
            >
              <X aria-hidden="true" />
            </button>
          </li>
        </ul>
        <Button size="sm" variant="secondary" @click="emit('pick')">
          <template #icon><FolderOpen aria-hidden="true" /></template>
          {{ t('import.addFiles') }}
        </Button>
      </div>

      <p v-if="entries.length === 0" class="import__hint">{{ t('import.dropHint') }}</p>

      <ul v-if="broken.length" class="import__errors" role="alert">
        <li v-for="entry in broken" :key="entry.key">
          {{
            t(entry.status === 'password' ? 'import.errorPassword' : 'import.errorInvalid', {
              name: entry.name,
            })
          }}
        </li>
      </ul>

      <template v-if="active && active.status === 'ready' && docs.has(active.key)">
        <div class="import__tools">
          <Input
            :model-value="active.rangeText"
            :label="t('import.range')"
            :placeholder="t('import.rangePlaceholder')"
            :error="rangeMessage(active)"
            :hint="
              t('import.selectedOf', { selected: active.selected.length, count: active.pageCount })
            "
            @update:model-value="onRangeInput(active, $event)"
          />
          <div class="import__bulk">
            <Button
              size="sm"
              variant="ghost"
              @click="
                select(
                  active,
                  Array.from({ length: active.pageCount }, (_, i) => i + 1),
                )
              "
            >
              {{ t('import.selectAll') }}
            </Button>
            <Button size="sm" variant="ghost" @click="select(active, [])">
              {{ t('import.clear') }}
            </Button>
          </div>
        </div>
        <div class="import__grid" data-testid="import-thumbs">
          <PdfPageThumb
            v-for="page in active.pageCount"
            :key="`${active.key}-${page}`"
            :doc="docs.get(active.key)!"
            :page="page"
            :selected="active.selected.includes(page)"
            @toggle="onThumbClick(active, page, $event)"
          />
        </div>
      </template>
      <p v-else-if="entries.some((e) => e.status === 'loading')" class="import__hint" role="status">
        {{ t('import.loading') }}
      </p>

      <fieldset v-if="hasPages" class="import__position">
        <legend>{{ t('import.position') }}</legend>
        <label v-for="value in ['end', 'before', 'after'] as const" :key="value">
          <input v-model="position" type="radio" name="import-position" :value="value" />
          {{ t(`import.position_${value}`) }}
        </label>
      </fieldset>

      <p v-if="failed" class="import__failed" role="alert">{{ t('import.failed') }}</p>
    </div>

    <template #footer>
      <Button variant="ghost" @click="open = false">{{ t('common.cancel') }}</Button>
      <Button :disabled="total === 0 || rangeInvalid" :loading="importing" @click="confirm">
        {{ t('import.confirm', total) }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.import {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.import__files {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.import__list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.import__file {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
}

.import__chip,
.import__remove {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1-5);
  height: var(--control-sm);
  border: 0;
  background: transparent;
  color: var(--color-text);
  font-size: var(--text-md);
  cursor: pointer;
}

.import__chip {
  max-width: 14rem;
  padding: 0 var(--space-2);
  border-radius: var(--radius) 0 0 var(--radius);
}

.import__chip--active {
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.import__chip:disabled {
  color: var(--color-text-muted);
  cursor: default;
}

.import__chip :deep(.lucide),
.import__remove :deep(.lucide) {
  width: var(--icon-md);
  height: var(--icon-md);
  flex: none;
}

.import__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import__badge {
  padding: 0 var(--space-1-5);
  border-radius: 999px;
  background: var(--color-accent);
  color: var(--color-accent-fg);
  font-size: var(--text-sm);
}

.import__remove {
  justify-content: center;
  width: var(--control-sm);
  border-radius: 0 var(--radius) var(--radius) 0;
  color: var(--color-text-muted);
}

.import__remove:hover {
  background: var(--color-bg-hover);
  color: var(--color-text);
}

.import__hint {
  padding: var(--space-6) 0;
  color: var(--color-text-muted);
  text-align: center;
}

.import__errors {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-error);
  border-radius: var(--radius);
  color: var(--color-error);
  list-style: none;
}

.import__tools {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
}

.import__tools > :first-child {
  flex: 1;
}

.import__bulk {
  display: flex;
  gap: var(--space-1);
  padding-top: var(--space-6);
}

.import__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
  gap: var(--space-2);
  max-height: 22rem;
  overflow: auto;
}

.import__position {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.import__position legend {
  margin-bottom: var(--space-1-5);
  font-weight: var(--weight-medium);
}

.import__position label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1-5);
  cursor: pointer;
}

.import__failed {
  color: var(--color-error);
}
</style>
