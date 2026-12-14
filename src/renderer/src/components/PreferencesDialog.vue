<script setup lang="ts">
/** App preferences: appearance and language, the pen, mouse and touch, and keyboard shortcuts. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  INPUT_ACTIONS,
  INPUT_PRESETS,
  INPUT_SOURCES,
  presetOf,
  type InputAction,
  type InputPreset,
  type InputSource,
} from '@shared/input'
import { LOCALE_NAMES, SUPPORTED_LOCALES, type AppLocale } from '@shared/locales'
import { THEME_PREFERENCES, type ThemePreference } from '@shared/preferences'
import { Dialog, Kbd, Select, Tabs, Toggle } from '@/components/ui'
import { useLocale } from '@/i18n/useLocale'
import { SHORTCUT_GROUPS } from '@/lib/shortcuts'
import { usePreferencesStore } from '@/stores/preferences'
import PenSettings from './PenSettings.vue'

const { t } = useI18n()
const preferences = usePreferencesStore()
const { preferred, systemLocale, setLocale } = useLocale()

const open = defineModel<boolean>('open', { default: false })

type Tab = 'appearance' | 'pen' | 'input' | 'shortcuts'
const tab = ref<Tab>('appearance')
const tabs = computed(() =>
  (['appearance', 'pen', 'input', 'shortcuts'] as const).map((value) => ({
    value,
    label: t(`preferences.tab_${value}`),
  })),
)

const theme = computed({
  get: () => preferences.theme,
  set: (value: ThemePreference) => preferences.setTheme(value),
})
const themes = computed(() =>
  THEME_PREFERENCES.map((value) => ({ value, label: t(`preferences.theme_${value}`) })),
)

const language = computed({
  get: (): 'system' | AppLocale => preferred.value ?? 'system',
  set: (value) => void setLocale(value === 'system' ? null : value),
})
const languages = computed(() => [
  {
    value: 'system' as const,
    label: t('settings.followSystem', { language: LOCALE_NAMES[systemLocale.value] }),
  },
  ...SUPPORTED_LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value], lang: value })),
])

const activePreset = computed(() => presetOf(preferences.input))
const presets = Object.keys(INPUT_PRESETS) as InputPreset[]

const actions = (source: InputSource) =>
  INPUT_ACTIONS[source].map((value) => ({ value, label: t(`preferences.action_${value}`) }))
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('preferences.title')"
    :close-label="t('common.close')"
    size="lg"
  >
    <Tabs v-model="tab" :items="tabs" :label="t('preferences.title')">
      <template #appearance>
        <div class="prefs">
          <div class="prefs__row">
            <span class="prefs__label">{{ t('preferences.theme') }}</span>
            <Select v-model="theme" :options="themes" :label="t('preferences.theme')" />
          </div>
          <div class="prefs__row">
            <span class="prefs__label">
              {{ t('preferences.invertPages') }}
              <small class="prefs__hint">{{ t('preferences.invertHint') }}</small>
            </span>
            <Toggle
              :pressed="preferences.invertPages"
              :label="t('preferences.invertPages')"
              data-testid="invert-pages"
              @update:pressed="preferences.setInvertPages($event)"
            >
              {{ t(preferences.invertPages ? 'preferences.on' : 'preferences.off') }}
            </Toggle>
          </div>
          <div class="prefs__row">
            <span class="prefs__label">{{ t('settings.language') }}</span>
            <Select v-model="language" :options="languages" :label="t('settings.language')" />
          </div>
        </div>
      </template>

      <template #pen>
        <div class="prefs">
          <PenSettings />
        </div>
      </template>

      <template #input>
        <div class="prefs">
          <div class="prefs__row">
            <span class="prefs__label">{{ t('preferences.preset') }}</span>
            <div class="prefs__presets" role="group" :aria-label="t('preferences.preset')">
              <Toggle
                v-for="preset in presets"
                :key="preset"
                :pressed="activePreset === preset"
                @update:pressed="preferences.applyPreset(preset)"
              >
                {{ t(`preferences.preset_${preset}`) }}
              </Toggle>
            </div>
          </div>
          <div v-for="source in INPUT_SOURCES" :key="source" class="prefs__row">
            <span class="prefs__label">{{ t(`preferences.source_${source}`) }}</span>
            <Select
              :model-value="preferences.input[source]"
              :options="actions(source)"
              :label="t(`preferences.source_${source}`)"
              :data-testid="`input-${source}`"
              @update:model-value="preferences.setInput(source, $event as InputAction)"
            />
          </div>
          <p class="prefs__hint">{{ t('preferences.inputHint') }}</p>
        </div>
      </template>

      <template #shortcuts>
        <div class="prefs">
          <section v-for="group in SHORTCUT_GROUPS" :key="group.id">
            <h3 class="prefs__group">{{ t(`shortcuts.group_${group.id}`) }}</h3>
            <dl class="prefs__shortcuts">
              <div v-for="item in group.items" :key="item.id" class="prefs__shortcut">
                <dt>{{ t(`shortcuts.${item.id}`) }}</dt>
                <dd>
                  <Kbd v-for="keys in item.keys" :key="keys" :shortcut="keys" />
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </template>
    </Tabs>
  </Dialog>
</template>

<style scoped>
.prefs {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  /* Every tab is as tall, so the dialog does not jump when switching. */
  height: min(24rem, calc(100vh - 16rem));
  overflow: auto;
}

.prefs__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.prefs__label {
  display: flex;
  flex-direction: column;
}

.prefs__hint {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.prefs__presets {
  display: flex;
  gap: var(--space-2);
}

.prefs__group {
  margin-bottom: var(--space-1);
  font-size: var(--text-md);
}

.prefs__shortcuts {
  margin: 0;
}

.prefs__shortcut {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border);
}

.prefs__shortcut dd {
  display: flex;
  gap: var(--space-2);
  margin: 0;
}
</style>
