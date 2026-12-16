<script setup lang="ts">
/**
 * The search field over the viewer. While it is open it reads the text of the PDF pages that were
 * not read yet, from the current page on, so the matches ahead show up first.
 */
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PdfPage } from '@shared/notebook'
import { IconButton, Input } from '@/components/ui'
import { useViewerContext } from '@/composables/useViewerContext'
import { createDebounced } from '@/lib/debounce'
import { matchesShortcut } from '@/lib/shortcut'
import { SHORTCUTS } from '@/lib/shortcuts'
import { useNotebookStore } from '@/stores/notebook'
import { useSearchStore } from '@/stores/search'

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const notebook = useNotebookStore()
const search = useSearchStore()
const { renderer } = useViewerContext()

const root = ref<HTMLElement | null>(null)
const typed = ref(search.query)
const debounced = createDebounced(() => search.setQuery(typed.value), 150)
watch(typed, () => debounced.schedule())

function focus(): void {
  void nextTick(() => root.value?.querySelector('input')?.select())
}
watch(() => search.focusRequest, focus)

/** Source pages the notebook shows, by text key. */
const wanted = computed(() => {
  const map = new Map<string, PdfPage>()
  for (const page of notebook.board?.pages ?? []) {
    const key = page.type === 'pdf' ? search.textKey(page) : null
    if (key && !map.has(key)) map.set(key, page as PdfPage)
  }
  return map
})
/** Pages whose text cannot be read, so they are not tried forever. */
const failed = ref(new Set<string>())
const done = computed(
  () => [...wanted.value.keys()].filter((k) => search.texts.has(k) || failed.value.has(k)).length,
)
const indexing = computed(() => done.value < wanted.value.size)

let alive = true
let reading = false

/** The next page to read: the first missing one from the current page on. */
function nextMissing(): [string, PdfPage] | undefined {
  const current = notebook.board?.pages[notebook.currentPageIndex]
  const all = [...wanted.value]
  const at = current?.type === 'pdf' ? all.findIndex(([k]) => k === search.textKey(current)) : -1
  const ordered = at > 0 ? [...all.slice(at), ...all.slice(0, at)] : all
  return ordered.find(([key]) => !search.texts.has(key) && !failed.value.has(key))
}

async function readPages(): Promise<void> {
  if (reading) return
  reading = true
  for (let next = nextMissing(); alive && next; next = nextMissing()) {
    const [key, page] = next
    const runs = await renderer.text(page)
    if (!alive) break
    if (runs) search.add(key, runs)
    else failed.value.add(key)
  }
  reading = false
}
watch(wanted, () => void readPages())

// The first match of a new query (or of a reopened bar), as soon as there is one.
watch(
  () => [search.needle, search.results.length] as const,
  () => {
    if (!search.active && search.results.length > 0) search.selectNearest()
  },
  { immediate: true },
)

const status = computed(() => {
  if (!search.needle) return ''
  const total = search.results.length
  if (total > 0) return t('search.count', { current: search.activeIndex + 1, total })
  return indexing.value ? '' : t('search.none')
})

function close(): void {
  search.close()
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  // Enter that confirms an input method's composition is not for us.
  if (event.isComposing) return
  // The app's shortcuts leave text fields alone, so the field answers for them.
  if (matchesShortcut(event, SHORTCUTS.search)) focus()
  else if (matchesShortcut(event, SHORTCUTS.searchNext)) search.step(1)
  else if (matchesShortcut(event, SHORTCUTS.searchPrevious)) search.step(-1)
  else if (event.key === 'Escape') close()
  else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    if (debounced.pending) void debounced.flush()
    else search.step(event.shiftKey ? -1 : 1)
  } else return
  event.preventDefault()
  event.stopPropagation()
}

onMounted(() => {
  focus()
  void readPages()
})
onBeforeUnmount(() => {
  alive = false
  debounced.cancel()
})
</script>

<template>
  <div ref="root" class="search" role="search" data-testid="search-bar" @keydown="onKeydown">
    <Input
      v-model="typed"
      size="sm"
      class="search__field"
      :aria-label="t('search.title')"
      :placeholder="t('search.placeholder')"
    />
    <span class="search__status" role="status" data-testid="search-status">{{ status }}</span>
    <IconButton
      size="sm"
      :label="t('search.previous')"
      shortcut="Shift+F3"
      :disabled="search.results.length === 0"
      @click="search.step(-1)"
    >
      <ChevronUp />
    </IconButton>
    <IconButton
      size="sm"
      :label="t('search.next')"
      shortcut="F3"
      :disabled="search.results.length === 0"
      @click="search.step(1)"
    >
      <ChevronDown />
    </IconButton>
    <IconButton size="sm" :label="t('search.close')" shortcut="Escape" @click="close">
      <X />
    </IconButton>
    <span v-if="indexing" class="search__progress" data-testid="search-progress">
      {{ t('search.indexing', { done, total: wanted.size }) }}
    </span>
  </div>
</template>

<style scoped>
.search {
  position: absolute;
  top: calc(var(--space-12) + var(--space-2));
  right: var(--space-4);
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  box-shadow: var(--shadow-md);
}

.search__field {
  width: 14rem;
}

.search__status {
  min-width: 5rem;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
}

.search__progress {
  flex-basis: 100%;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}
</style>
