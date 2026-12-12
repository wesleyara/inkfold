<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import { useTheme } from './composables/useTheme'
import { useAppStore } from './stores/app'

const app = useAppStore()
useTheme()

// Dev-only design system catalog at #/catalog; tree-shaken from production builds.
const CatalogPage = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./dev/CatalogPage.vue'))
  : null
const hash = ref(window.location.hash)
const onHashChange = (): void => {
  hash.value = window.location.hash
}
window.addEventListener('hashchange', onHashChange)
onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
</script>

<template>
  <TooltipProvider :delay-duration="500" :skip-delay-duration="200">
    <component :is="CatalogPage" v-if="CatalogPage && hash === '#/catalog'" />
    <main v-else>
      <h1>pdf-board</h1>
      <p>Clicks: {{ app.count }}</p>
      <button type="button" @click="app.increment()">Increment</button>
    </main>
  </TooltipProvider>
</template>
