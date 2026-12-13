import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { NotebookFileResult, RecentNotebook } from '@shared/ipc'

/** Recent notebooks shown on the start screen (stored by the main process). */
export const useRecentsStore = defineStore('recents', () => {
  const items = ref<RecentNotebook[]>([])
  const loaded = ref(false)

  async function refresh(): Promise<void> {
    items.value = await window.api.listRecents()
    loaded.value = true
  }

  async function remove(path: string): Promise<void> {
    items.value = items.value.filter((item) => item.path !== path)
    await window.api.removeRecent(path)
  }

  /** Runs a file action and reloads the list: also after a failure, which may mean it is stale. */
  async function act(action: Promise<NotebookFileResult>): Promise<NotebookFileResult> {
    const result = await action
    await refresh()
    return result
  }

  const rename = (path: string, name: string) => act(window.api.renameNotebook(path, name))
  const duplicate = (path: string, copyName: string) =>
    act(window.api.duplicateNotebook(path, copyName))
  const trash = (path: string) => act(window.api.trashNotebook(path))
  const reveal = (path: string) => window.api.revealRecent(path)
  const copyPath = (path: string) => window.api.copyRecentPath(path)

  return { items, loaded, refresh, remove, rename, duplicate, trash, reveal, copyPath }
})
