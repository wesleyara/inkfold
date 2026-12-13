import { ref } from 'vue'

const open = ref(false)

/** Whether the preferences dialog is showing; any screen can open it. */
export function usePreferencesDialog() {
  return { open, show: (): void => void (open.value = true) }
}
