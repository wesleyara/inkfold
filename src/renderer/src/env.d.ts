/// <reference types="vite/client" />
import type { PdfBoardApi } from '@shared/ipc'

declare global {
  interface Window {
    api: PdfBoardApi
  }
}
