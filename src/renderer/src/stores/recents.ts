import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { RecentNotebook } from '@shared/ipc'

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

  return { items, loaded, refresh, remove }
})
