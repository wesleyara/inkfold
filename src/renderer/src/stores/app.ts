import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useAppStore = defineStore('app', () => {
  const count = ref(0)
  function increment(): void {
    count.value += 1
  }
  return { count, increment }
})
