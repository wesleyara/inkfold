<script setup lang="ts">
/** Start screen: new / open actions and the recent notebooks list. */
import { FilePlus2, FolderOpen } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RecentNotebook } from '@shared/ipc'
import { Button } from '@/components/ui'
import { useNotebookStore } from '@/stores/notebook'
import { useRecentsStore } from '@/stores/recents'
import BrandMark from './BrandMark.vue'
import PreferencesButton from './PreferencesButton.vue'
import OpenErrorAlert from './OpenErrorAlert.vue'
import RecentNotebookCard from './RecentNotebookCard.vue'
import RenameNotebookDialog from './RenameNotebookDialog.vue'
import TrashNotebookDialog from './TrashNotebookDialog.vue'

const { t } = useI18n()
const notebook = useNotebookStore()
const recents = useRecentsStore()

const showEmpty = computed(() => recents.loaded && recents.items.length === 0)

onMounted(() => void recents.refresh())

async function openRecent(path: string): Promise<void> {
  if (!(await notebook.open(path))) await recents.refresh()
}

async function removeFromList(path: string): Promise<void> {
  forgetError(path)
  await recents.remove(path)
}

/** An error about a file that is no longer at `path` is stale. */
function forgetError(path: string): void {
  if (notebook.openError?.path === path) notebook.clearOpenError()
}

const renaming = ref<RecentNotebook | null>(null)
const trashing = ref<RecentNotebook | null>(null)
const duplicateError = ref<string | null>(null)

async function duplicate(item: RecentNotebook): Promise<void> {
  duplicateError.value = null
  const result = await recents.duplicate(item.path, t('recents.copyName', { name: item.name }))
  if (result.ok) return
  duplicateError.value =
    result.error === 'not-found'
      ? t('errors.notFound')
      : t('recents.duplicateFailed', { message: result.message ?? '' })
}
</script>

<template>
  <div class="home">
    <header class="home__bar">
      <span class="home__brand"><BrandMark />{{ t('app.name') }}</span>
      <PreferencesButton />
    </header>
    <main class="home__main">
      <h1 class="home__title">{{ t('home.recent') }}</h1>
      <p class="home__tagline">{{ t('app.tagline') }}</p>
      <div class="home__actions">
        <Button variant="primary" @click="notebook.create()">
          <template #icon><FilePlus2 aria-hidden="true" /></template>
          {{ t('home.newNotebook') }}
        </Button>
        <Button @click="notebook.open()">
          <template #icon><FolderOpen aria-hidden="true" /></template>
          {{ t('home.openNotebook') }}
        </Button>
      </div>

      <OpenErrorAlert
        v-if="notebook.openError"
        class="home__alert"
        :error="notebook.openError"
        @dismiss="notebook.clearOpenError()"
        @remove="removeFromList"
      />

      <p v-if="duplicateError" class="home__error" role="alert">{{ duplicateError }}</p>

      <ul v-if="recents.items.length" class="home__recents" :aria-label="t('home.recent')">
        <li v-for="item in recents.items" :key="item.path">
          <RecentNotebookCard
            :item="item"
            @open="openRecent(item.path)"
            @reveal="recents.reveal(item.path)"
            @rename="renaming = item"
            @duplicate="duplicate(item)"
            @copy-path="recents.copyPath(item.path)"
            @trash="trashing = item"
            @remove="removeFromList(item.path)"
          />
        </li>
      </ul>
      <p v-else-if="showEmpty" class="home__empty">{{ t('home.empty') }}</p>
    </main>
    <RenameNotebookDialog :item="renaming" @close="renaming = null" @renamed="forgetError" />
    <TrashNotebookDialog :item="trashing" @close="trashing = null" @trashed="forgetError" />
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.home__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 2.75rem;
  padding: 0 var(--space-3) 0 var(--space-4);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.home__brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-family: var(--font-display);
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
  letter-spacing: var(--tracking-display);
}

.home__main {
  width: 100%;
  max-width: 64rem;
  margin: 0 auto;
  padding: var(--space-10) var(--space-8);
  overflow: auto;
}

.home__title {
  font-size: var(--text-2xl);
}

.home__tagline {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
  font-size: var(--text-base);
}

.home__actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-6);
}

.home__error {
  margin-top: var(--space-6);
  color: var(--color-error);
}

.home__alert {
  margin-top: var(--space-6);
}

.home__recents {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--space-4);
  margin: var(--space-8) 0 0;
  padding: 0;
  list-style: none;
}

.home__empty {
  margin-top: var(--space-8);
  padding: var(--space-8);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius);
  color: var(--color-text-muted);
  text-align: center;
}
</style>
