<script setup lang="ts">
/**
 * Placeholder start screen until the recent-notebooks screen (F1) lands.
 * Every string goes through vue-i18n.
 */
import { FilePlus2, FolderOpen } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { Button } from '@/components/ui'
import BrandMark from './BrandMark.vue'
import LanguageMenu from './LanguageMenu.vue'

const { t } = useI18n()
</script>

<template>
  <div class="home">
    <header class="home__bar">
      <span class="home__brand"><BrandMark />{{ t('app.name') }}</span>
      <LanguageMenu />
    </header>
    <main class="home__main">
      <h1 class="home__title">{{ t('home.recent') }}</h1>
      <p class="home__tagline">{{ t('app.tagline') }}</p>
      <div class="home__actions">
        <Button variant="primary">
          <template #icon><FilePlus2 aria-hidden="true" /></template>
          {{ t('home.newNotebook') }}
        </Button>
        <Button>
          <template #icon><FolderOpen aria-hidden="true" /></template>
          {{ t('home.openNotebook') }}
        </Button>
      </div>
      <p class="home__empty">{{ t('home.empty') }}</p>
    </main>
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.home__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 2.75rem;
  padding: 0 var(--space-3) 0 var(--space-4);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.home__brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-family: var(--font-display);
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
  letter-spacing: var(--tracking-display);
}

.home__main {
  width: 100%;
  max-width: 56rem;
  margin: 0 auto;
  padding: var(--space-10) var(--space-8);
}

.home__title {
  font-size: var(--text-2xl);
}

.home__tagline {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
  font-size: var(--text-base);
}

.home__actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-6);
}

.home__empty {
  margin-top: var(--space-8);
  padding: var(--space-8);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius);
  color: var(--color-text-muted);
  text-align: center;
}
</style>
