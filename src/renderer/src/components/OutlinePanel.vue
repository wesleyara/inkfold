<script setup lang="ts">
/**
 * The outlines of the PDFs whose pages are in the notebook, grouped by PDF when there is more than
 * one. An entry goes to the first notebook page showing its source page.
 */
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { outlinedSources, outlineRows, type OutlineRow } from '@shared/outline'
import { Tooltip } from '@/components/ui'
import { useNotebookStore } from '@/stores/notebook'
import { useViewerStore } from '@/stores/viewer'

const { t } = useI18n()
const notebook = useNotebookStore()
const viewer = useViewerStore()

/** For each source, the first notebook page of each of its pages. */
const firstPages = computed(() => {
  const map = new Map<string, Map<number, number>>()
  notebook.board?.pages.forEach((page, index) => {
    if (page.type !== 'pdf') return
    let pages = map.get(page.source)
    if (!pages) map.set(page.source, (pages = new Map()))
    if (!pages.has(page.sourcePage)) pages.set(page.sourcePage, index)
  })
  return map
})

const groups = computed(() =>
  outlinedSources(notebook.board?.sources ?? [], firstPages.value).map((source) => ({
    id: source.id,
    name: source.name,
    open: !viewer.outlineToggled.has(source.hash),
    toggleKey: source.hash,
    rows: outlineRows(
      source.outline ?? [],
      (page) => firstPages.value.get(source.id)?.get(page),
      // The PDF says how an entry starts; a click flips that.
      (key, entry) =>
        viewer.outlineToggled.has(`${source.hash}:${key}`) === (entry.collapsed === true),
    ),
  })),
)

const grouped = computed(() => groups.value.length > 1)
const empty = computed(() => groups.value.length === 0)

function go(row: OutlineRow): void {
  if (row.target === null) return
  notebook.currentPageIndex = row.target
  viewer.requestScroll()
}
</script>

<template>
  <nav class="outline" :aria-label="t('outline.tab')" data-testid="outline">
    <p v-if="empty" class="outline__empty" data-testid="outline-empty">{{ t('outline.empty') }}</p>
    <template v-else>
      <section v-for="group in groups" :key="group.id" data-testid="outline-group">
        <button
          v-if="grouped"
          type="button"
          class="outline__group"
          :aria-expanded="group.open"
          @click="viewer.toggleOutline(group.toggleKey)"
        >
          <ChevronDown v-if="group.open" aria-hidden="true" />
          <ChevronRight v-else aria-hidden="true" />
          <span>{{ group.name }}</span>
        </button>
        <ul v-if="!grouped || group.open" class="outline__list">
          <li
            v-for="row in group.rows"
            :key="row.key"
            class="outline__row"
            :style="{ paddingLeft: `calc(${row.depth} * var(--space-3))` }"
          >
            <button
              v-if="row.hasChildren"
              type="button"
              class="outline__toggle"
              :aria-expanded="row.open"
              :aria-label="
                t(row.open ? 'outline.collapse' : 'outline.expand', { title: row.title })
              "
              data-testid="outline-toggle"
              @click="viewer.toggleOutline(`${group.toggleKey}:${row.key}`)"
            >
              <ChevronDown v-if="row.open" aria-hidden="true" />
              <ChevronRight v-else aria-hidden="true" />
            </button>
            <span v-else class="outline__toggle" aria-hidden="true" />
            <!-- `aria-disabled`, not `disabled`: a disabled button would never open its tooltip. -->
            <Tooltip v-if="row.target === null" :content="t('outline.notInNotebook')" side="right">
              <button
                type="button"
                class="outline__entry outline__entry--off"
                aria-disabled="true"
                data-testid="outline-entry"
              >
                {{ row.title }}
              </button>
            </Tooltip>
            <button
              v-else
              type="button"
              class="outline__entry"
              :aria-current="row.target === notebook.currentPageIndex ? 'page' : undefined"
              data-testid="outline-entry"
              @click="go(row)"
            >
              <span class="outline__title">{{ row.title }}</span>
              <span class="outline__page" aria-hidden="true">{{ row.target + 1 }}</span>
            </button>
          </li>
        </ul>
      </section>
    </template>
  </nav>
</template>

<style scoped>
.outline {
  height: 100%;
  padding: var(--space-2);
  overflow-y: auto;
  font-size: var(--text-sm);
}

.outline__empty {
  padding: var(--space-2);
  color: var(--color-text-muted);
}

.outline__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.outline__row {
  display: flex;
  align-items: flex-start;
}

.outline__group,
.outline__toggle,
.outline__entry {
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.outline__group {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  width: 100%;
  min-height: var(--control-sm);
  padding: 0;
  font-weight: var(--weight-semibold);
  overflow-wrap: anywhere;
}

.outline__group svg,
.outline__toggle svg {
  flex: none;
  width: 0.875rem;
  height: 0.875rem;
}

.outline__toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: var(--control-sm);
  padding: 0;
  color: var(--color-text-muted);
}

span.outline__toggle {
  cursor: default;
}

.outline__entry {
  display: flex;
  flex: 1;
  gap: var(--space-2);
  align-items: baseline;
  min-width: 0;
  min-height: var(--control-sm);
  padding: var(--space-1-5);
  overflow-wrap: anywhere;
}

.outline__title {
  flex: 1;
}

.outline__page {
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.outline__group:hover,
.outline__entry:not(.outline__entry--off):hover {
  background: var(--color-accent-subtle);
}

.outline__entry[aria-current='page'] {
  color: var(--color-accent);
}

.outline__entry--off {
  color: var(--color-text-disabled);
  cursor: default;
}
</style>
