<script setup lang="ts">
/** The search matches on one page. It takes no pointer events, so drawing is not affected. */
import { computed } from 'vue'
import type { NotebookPage } from '@shared/notebook'
import type { PageSize } from '@shared/page-template'
import { linkBox } from '@/lib/page-links'
import { useSearchStore } from '@/stores/search'

const props = defineProps<{
  page: NotebookPage
  /** Unrotated size in points; `null` while the PDF page is loading. */
  size: PageSize | null
}>()

const search = useSearchStore()

const boxes = computed(() => {
  const { page, size } = props
  if (!size) return []
  return search.results.flatMap((result, index) => {
    if (result.pageId !== page.id) return []
    const active = index === search.activeIndex
    return result.rects().map((rect) => {
      const box = linkBox(rect, size, page.rotation)
      return {
        active,
        style: {
          left: `${box.left}%`,
          top: `${box.top}%`,
          width: `${box.width}%`,
          height: `${box.height}%`,
        },
      }
    })
  })
})
</script>

<template>
  <div class="matches" aria-hidden="true">
    <div
      v-for="(box, index) in boxes"
      :key="index"
      class="matches__box"
      :class="{ 'matches__box--active': box.active }"
      :style="box.style"
      data-testid="search-match"
      :data-active="box.active || undefined"
    />
  </div>
</template>

<style scoped>
.matches {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.matches__box {
  position: absolute;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-warning) 30%, transparent);
}

.matches__box--active {
  outline: 2px solid var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 30%, transparent);
}
</style>
