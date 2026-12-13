<script setup lang="ts">
/**
 * One entry of the recent notebooks list: thumbnail, name, last opened date and path. Its actions
 * come from a right click, the "⋯" button, or Shift+F10 / the menu key.
 */
import { Ellipsis, FileQuestion, NotebookText, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RecentNotebook } from '@shared/ipc'
import { ContextMenu, DropdownMenu, IconButton } from '@/components/ui'
import RecentMenuItems, { type RecentAction } from './RecentMenuItems.vue'

const props = defineProps<{ item: RecentNotebook }>()
const emit = defineEmits<{
  open: []
  reveal: []
  rename: []
  duplicate: []
  copyPath: []
  remove: []
  trash: []
}>()

const { t, locale } = useI18n()

const menuOpen = ref(false)

function onAction(action: RecentAction): void {
  // `emit` is typed per event name, so a union needs the cast.
  ;(emit as (event: RecentAction) => void)(action)
}

/** Handled here (and the native `contextmenu` cancelled) so the keyboard opens a single menu. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  event.preventDefault()
  menuOpen.value = true
}

const date = computed(() =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(props.item.lastOpenedAt),
  ),
)
</script>

<template>
  <ContextMenu>
    <template #trigger>
      <article class="recent" :class="{ 'recent--missing': !item.exists }" @keydown="onKeydown">
        <button type="button" class="recent__open" :title="item.path" @click="$emit('open')">
          <span class="recent__thumb">
            <img v-if="item.thumbnail && item.exists" :src="item.thumbnail" alt="" />
            <FileQuestion v-else-if="!item.exists" aria-hidden="true" />
            <NotebookText v-else aria-hidden="true" />
          </span>
          <span class="recent__name">{{ item.name }}</span>
          <span class="recent__meta">
            {{ item.exists ? t('home.openedAt', { date }) : t('home.missing') }}
          </span>
          <span class="recent__path"
            ><bdi dir="ltr">{{ item.path }}</bdi></span
          >
        </button>
        <span class="recent__actions">
          <span class="recent__remove">
            <IconButton
              size="sm"
              variant="secondary"
              :label="t('home.removeRecent', { name: item.name })"
              @click="$emit('remove')"
            >
              <X />
            </IconButton>
          </span>
          <DropdownMenu v-model:open="menuOpen" align="end">
            <template #trigger>
              <IconButton
                size="sm"
                variant="secondary"
                :label="t('recents.more', { name: item.name })"
              >
                <Ellipsis />
              </IconButton>
            </template>
            <RecentMenuItems menu="dropdown" :missing="!item.exists" @action="onAction" />
          </DropdownMenu>
        </span>
      </article>
    </template>
    <RecentMenuItems menu="context" :missing="!item.exists" @action="onAction" />
  </ContextMenu>
</template>

<style scoped>
.recent {
  position: relative;
}

.recent__open {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  width: 100%;
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-elevated);
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-out);
}

.recent__open:hover {
  border-color: var(--color-border-strong);
}

.recent__open:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.recent__thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 3 / 4;
  margin-bottom: var(--space-2);
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--color-canvas);
  color: var(--color-text-muted);
}

.recent__thumb img {
  max-width: 100%;
  max-height: 100%;
  box-shadow: var(--shadow-page);
}

.recent__thumb .lucide {
  width: var(--space-8);
  height: var(--space-8);
}

.recent__name {
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent__meta {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.recent--missing .recent__meta {
  color: var(--color-error);
}

.recent__path {
  overflow: hidden;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
  direction: rtl;
}

.recent__actions {
  position: absolute;
  top: var(--space-3);
  right: var(--space-3);
  display: flex;
  gap: var(--space-1);
}

.recent__remove {
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-out);
}

.recent:hover .recent__remove,
.recent__remove:focus-within {
  opacity: 1;
}
</style>
