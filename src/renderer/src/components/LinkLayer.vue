<script setup lang="ts">
/**
 * The links of one PDF page. It takes no pointer events (`usePageLinks` finds links by position);
 * while links can be followed they are outlined and reachable with the keyboard.
 */
import { computed, shallowRef, watch } from 'vue'
import type { PageLink } from '@shared/links'
import type { NotebookPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import type { NotebookLink } from '@/composables/usePageLinks'
import { useViewerContext } from '@/composables/useViewerContext'
import { linkBox } from '@/lib/page-links'

const props = defineProps<{
  page: NotebookPage
  /** Unrotated size in points; `null` while the PDF page is loading. */
  size: PageSize | null
  /** Links can be followed now. */
  active: boolean
  describe: (link: NotebookLink) => string
}>()

defineEmits<{ follow: [link: NotebookLink] }>()

const { renderer } = useViewerContext()
const links = shallowRef<PageLink[]>([])

watch(
  () => (props.page.type === 'pdf' ? `${props.page.source}:${props.page.sourcePage}` : null),
  async (key) => {
    const page = props.page
    links.value = []
    if (key === null || page.type !== 'pdf') return
    const read = await renderer.links(page)
    if (props.page === page) links.value = read
  },
  { immediate: true },
)

const shown = computed(() => {
  const { page, size } = props
  if (page.type !== 'pdf' || !size) return []
  return links.value.map(({ rect, target }) => {
    const box = linkBox(rect, size, page.rotation)
    return {
      link: { ...target, source: page.source } as NotebookLink,
      url: target.kind === 'url' ? target.url : undefined,
      sourcePage: target.kind === 'page' ? (target.sourcePage ?? '') : undefined,
      style: {
        left: `${box.left}%`,
        top: `${box.top}%`,
        width: `${box.width}%`,
        height: `${box.height}%`,
      },
    }
  })
})
</script>

<template>
  <div class="links" :aria-hidden="active ? undefined : true">
    <!-- Keyboard only: a click with no pointer has `detail` 0. -->
    <button
      v-for="(item, index) in shown"
      :key="index"
      type="button"
      class="links__link"
      :class="{ 'links__link--active': active }"
      :style="item.style"
      :tabindex="active ? 0 : -1"
      :aria-label="describe(item.link)"
      data-link
      :data-source="item.link.source"
      :data-url="item.url"
      :data-page="item.sourcePage"
      data-testid="page-link"
      @click="$event.detail === 0 && $emit('follow', item.link)"
    />
  </div>
</template>

<style scoped>
.links {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.links__link {
  position: absolute;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  pointer-events: none;
}

.links__link--active {
  border-color: var(--color-accent);
}

.links__link:focus-visible {
  outline: 2px solid var(--color-focus);
}
</style>
