<script setup lang="ts">
import { Settings } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { IconButton } from '@/components/ui'
import { usePreferencesDialog } from '@/composables/usePreferencesDialog'
import { SHORTCUTS } from '@/lib/shortcuts'

const { t } = useI18n()
const { show } = usePreferencesDialog()
</script>

<template>
  <IconButton
    :label="t('preferences.title')"
    :shortcut="SHORTCUTS.preferences"
    data-testid="open-preferences"
    @click="show"
  >
    <Settings />
  </IconButton>
</template>
