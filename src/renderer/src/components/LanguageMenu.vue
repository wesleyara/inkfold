<script setup lang="ts">
import { Check, Languages } from 'lucide-vue-next'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { LOCALE_NAMES, SUPPORTED_LOCALES, type AppLocale } from '@shared/locales'
import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui'
import { useLocale } from '@/i18n/useLocale'

const { t } = useI18n()
const { preferred, systemLocale, effective, setLocale } = useLocale()

const systemLabel = computed(() =>
  t('settings.followSystem', { language: LOCALE_NAMES[systemLocale.value] }),
)

function choose(locale: AppLocale | null): void {
  void setLocale(locale)
}
</script>

<template>
  <DropdownMenu align="end">
    <template #trigger>
      <Button variant="ghost" size="sm" :title="t('settings.language')">
        <template #icon><Languages aria-hidden="true" /></template>
        {{ LOCALE_NAMES[effective] }}
      </Button>
    </template>
    <DropdownMenuItem data-testid="locale-system" @select="choose(null)">
      <template #icon>
        <Check :style="{ visibility: preferred === null ? 'visible' : 'hidden' }" />
      </template>
      {{ systemLabel }}
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem
      v-for="locale in SUPPORTED_LOCALES"
      :key="locale"
      :data-testid="`locale-${locale}`"
      :lang="locale"
      @select="choose(locale)"
    >
      <template #icon>
        <Check :style="{ visibility: preferred === locale ? 'visible' : 'hidden' }" />
      </template>
      {{ LOCALE_NAMES[locale] }}
    </DropdownMenuItem>
  </DropdownMenu>
</template>
