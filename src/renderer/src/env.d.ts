/// <reference types="vite/client" />
import type { InkfoldApi } from '@shared/ipc'

declare global {
  interface Window {
    api: InkfoldApi
  }
}
