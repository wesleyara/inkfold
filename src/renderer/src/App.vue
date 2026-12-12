<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import HomePage from './components/HomePage.vue'
import { useTheme } from './composables/useTheme'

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
    <HomePage v-else />
  </TooltipProvider>
</template>
