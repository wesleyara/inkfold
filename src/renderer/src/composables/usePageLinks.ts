/**
 * Following the links of PDF pages. The link elements (`LinkLayer.vue`) take no pointer events, so
 * the pen draws over them as over paper: the viewer finds them by position instead. A link is
 * followed by a tap that would otherwise move the page (hand tool, mouse or finger set to
 * navigate), or by Ctrl/Cmd+click with any tool.
 */

import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolvePress } from '@shared/input'
import { externalUrl, firstPagesBySource, type LinkTarget } from '@shared/links'
import { useInkStore } from '@/stores/ink'
import { useNotebookStore } from '@/stores/notebook'
import { usePreferencesStore } from '@/stores/preferences'
import { useViewerStore } from '@/stores/viewer'

/** A link of a notebook page; `source` is the PDF its page numbers belong to. */
export type NotebookLink = LinkTarget & { source: string }

/** How far (CSS px) a press may wander and still be a tap. */
const TAP_DISTANCE = 5
const NOTICE_MS = 4000

export function usePageLinks() {
  const { t } = useI18n()
  const notebook = useNotebookStore()
  const viewer = useViewerStore()
  const ink = useInkStore()
  const preferences = usePreferencesStore()

  const modHeld = ref(false)
  /** The link under the pointer, with its tooltip text and where to put it. */
  const hovered = shallowRef<{ text: string; x: number; y: number } | null>(null)
  const notice = ref<string | null>(null)
  /** The web or mail address waiting for the user to confirm. */
  const confirming = ref<string | null>(null)

  /** The notebook page an internal link goes to, if it has one. */
  function targetPage(link: NotebookLink): number | undefined {
    if (link.kind !== 'page' || link.sourcePage === null) return undefined
    const pages = notebook.board?.pages ?? []
    return firstPagesBySource(pages).get(link.source)?.get(link.sourcePage)
  }

  function describe(link: NotebookLink): string {
    if (link.kind === 'url') return link.url
    const index = targetPage(link)
    return index === undefined
      ? t('links.notInNotebook')
      : t('links.goToPage', { number: index + 1 })
  }

  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  function say(message: string): void {
    notice.value = message
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice.value = null), NOTICE_MS)
  }

  function follow(link: NotebookLink): void {
    hovered.value = null
    if (link.kind === 'url') {
      const url = externalUrl(link.url)
      if (url) confirming.value = url
      else say(t('links.blocked'))
      return
    }
    const index = targetPage(link)
    if (index === undefined) return say(t('links.notInNotebook'))
    notebook.currentPageIndex = index
    viewer.requestScroll()
  }

  async function openConfirmed(): Promise<void> {
    const url = confirming.value
    confirming.value = null
    if (!url) return
    try {
      await window.api.openExternal(url)
    } catch (error) {
      console.warn('Could not open a link', error)
      say(t('links.openFailed'))
    }
  }

  function linkOf(element: HTMLElement): NotebookLink {
    const { source = '', url, page } = element.dataset
    return url !== undefined
      ? { kind: 'url', url, source }
      : { kind: 'page', sourcePage: page ? Number(page) : null, source }
  }

  function elementAt(event: PointerEvent): HTMLElement | null {
    const target = event.target
    if (!(target instanceof Element) || target.closest('textarea, input, [contenteditable]'))
      return null
    const page = target.closest('.viewer__page')
    const elements = page ? [...page.querySelectorAll<HTMLElement>('[data-link]')] : []
    // The last one is on top.
    return (
      elements.reverse().find((element) => {
        const box = element.getBoundingClientRect()
        return (
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        )
      }) ?? null
    )
  }

  const navigates = (pointerType: string): boolean =>
    resolvePress({ pointerType, button: 0, buttons: 1 }, preferences, ink.tool)?.action === 'pan'

  let pending: { id: number; x: number; y: number; link: NotebookLink } | null = null

  /** Capture phase: a Ctrl+click on a link must not reach the drawing surface. */
  function onPointerDown(event: PointerEvent): void {
    hovered.value = null
    // A second finger makes a pinch.
    if (!event.isPrimary) return void (pending = null)
    pending = null
    if (event.button !== 0) return
    const element = elementAt(event)
    if (!element) return
    const pans = navigates(event.pointerType)
    if (!pans && !event.ctrlKey && !event.metaKey) return
    pending = { id: event.pointerId, x: event.clientX, y: event.clientY, link: linkOf(element) }
    if (!pans) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const wandered = (event: PointerEvent): boolean =>
    Math.hypot(event.clientX - pending!.x, event.clientY - pending!.y) > TAP_DISTANCE

  function onPointerMove(event: PointerEvent): void {
    if (pending?.id === event.pointerId && wandered(event)) pending = null
    const element =
      event.buttons === 0 &&
      event.pointerType !== 'touch' &&
      (event.ctrlKey || event.metaKey || navigates(event.pointerType))
        ? elementAt(event)
        : null
    if (!element) return void (hovered.value = null)
    const box = element.getBoundingClientRect()
    hovered.value = { text: describe(linkOf(element)), x: box.left + box.width / 2, y: box.bottom }
  }

  // On the window: a pan captures the pointer, so the release is not where the press was.
  function onPointerUp(event: PointerEvent): void {
    if (pending?.id !== event.pointerId) return
    const { link } = pending
    const tap = !wandered(event)
    pending = null
    if (tap) follow(link)
  }

  function onPointerCancel(event: PointerEvent): void {
    if (pending?.id === event.pointerId) pending = null
  }

  const onKey = (event: KeyboardEvent): void => {
    modHeld.value = event.ctrlKey || event.metaKey
    if (!modHeld.value) hovered.value = null
  }
  const onBlur = (): void => void (modHeld.value = false)

  onMounted(() => {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerCancel, true)
  })
  onBeforeUnmount(() => {
    clearTimeout(noticeTimer)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', onKey, true)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerCancel, true)
  })

  return {
    modHeld,
    hovered,
    notice,
    confirming,
    describe,
    follow,
    openConfirmed,
    onPointerDown,
    onPointerMove,
  }
}
