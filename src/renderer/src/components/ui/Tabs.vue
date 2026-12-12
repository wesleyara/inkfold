<script setup lang="ts" generic="T extends string">
import { TabsContent, TabsIndicator, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'

export interface TabItem<V extends string = string> {
  value: V
  label: string
  disabled?: boolean
}

defineProps<{
  items: TabItem<T>[]
  /** Accessible name of the tab list. */
  label: string
}>()

const model = defineModel<T>({ required: true })

defineSlots<Record<string, () => unknown>>()
</script>

<template>
  <TabsRoot v-model="model" class="tabs">
    <TabsList class="tabs__list" :aria-label="label">
      <TabsIndicator class="tabs__indicator" />
      <TabsTrigger
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        :disabled="item.disabled"
        class="tabs__trigger"
      >
        {{ item.label }}
      </TabsTrigger>
    </TabsList>
    <TabsContent v-for="item in items" :key="item.value" :value="item.value" class="tabs__content">
      <slot :name="item.value" />
    </TabsContent>
  </TabsRoot>
</template>

<style scoped>
.tabs__list {
  position: relative;
  display: flex;
  gap: var(--space-4);
  border-bottom: 1px solid var(--color-border);
}

.tabs__trigger {
  height: var(--control-lg);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-muted);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  cursor: pointer;
}

.tabs__trigger:hover:not([data-disabled]) {
  color: var(--color-text);
}

.tabs__trigger[data-state='active'] {
  color: var(--color-text);
}

.tabs__trigger[data-disabled] {
  color: var(--color-text-disabled);
  cursor: not-allowed;
}

.tabs__indicator {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: var(--reka-tabs-indicator-size);
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--color-accent);
  transform: translateX(var(--reka-tabs-indicator-position));
  transition:
    width var(--duration-normal) var(--ease-out),
    transform var(--duration-normal) var(--ease-out);
}

.tabs__content {
  padding-top: var(--space-4);
}

.tabs__content:focus-visible {
  outline-offset: 4px;
}
</style>
