<script setup lang="ts">
import { useAppStore } from './stores/app'

const app = useAppStore()
</script>

<template>
  <main>
    <h1>pdf-board</h1>
    <p>Clicks: {{ app.count }}</p>
    <button type="button" @click="app.increment()">Increment</button>
  </main>
</template>
