<script setup lang="ts">
/** The "Pens" preferences: what the pen has, what each input does, and a place to try it. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  defaultPenSettings,
  MAX_SIDE_BUTTONS,
  PEN_ACTIONS,
  PEN_BRANDS,
  PEN_TIP_ACTIONS,
  withButtonCount,
  withDefaultActions,
  withDetection,
  withEraserEnd,
  type PenAction,
  type PenBrand,
  type PenDetection,
  type PenSettings,
  type PenTipAction,
  type PressSource,
} from '@shared/input'
import { Button, Select, Toggle } from '@/components/ui'
import { useInkStore } from '@/stores/ink'
import { usePreferencesStore } from '@/stores/preferences'
import PenDiagram from './PenDiagram.vue'
import PenTester from './PenTester.vue'

const { t } = useI18n()
const preferences = usePreferencesStore()
const ink = useInkStore()

const pen = computed(() => preferences.pen)
const active = ref<PressSource | null>(null)

const BRAND_NAMES: Record<Exclude<PenBrand, 'generic'>, string> = {
  wacom: 'Wacom',
  xppen: 'XP-Pen',
  huion: 'Huion',
}
const brands = computed(() =>
  PEN_BRANDS.map((value) => ({
    value,
    label: value === 'generic' ? t('pen.brandGeneric') : BRAND_NAMES[value],
  })),
)
const counts = Array.from({ length: MAX_SIDE_BUTTONS + 1 }, (_, i) => ({
  value: String(i),
  label: String(i),
}))
const actions = computed(() =>
  PEN_ACTIONS.map((value) => ({ value, label: t(`pen.action_${value}`) })),
)
const tipActions = computed(() =>
  PEN_TIP_ACTIONS.map((value) => ({ value, label: t(`pen.action_${value}`) })),
)

const brand = computed({
  get: () => pen.value.brand,
  set: (value: PenBrand) => preferences.setPen(defaultPenSettings(value)),
})
const count = computed({
  get: () => String(pen.value.buttons.length),
  set: (value: string) => preferences.setPen(withButtonCount(pen.value, Number(value))),
})
const tip = computed({
  get: () => pen.value.tip,
  set: (value: PenTipAction) => preferences.setPen({ ...pen.value, tip: value }),
})
const eraser = computed({
  get: () => pen.value.eraser,
  set: (value: PenAction) => preferences.setPen({ ...pen.value, eraser: value }),
})

function setSide(index: number, action: PenAction): void {
  const side: PenSettings['side'] = [...pen.value.side]
  side[index] = action
  preferences.setPen({ ...pen.value, side })
}

function detected(found: PenDetection): void {
  preferences.setPen(withDetection(pen.value, found))
}

function restore(): void {
  preferences.setPen(withDefaultActions(pen.value))
  ink.pressure = true
}
</script>

<template>
  <div class="pen-settings">
    <h3 class="pen-settings__title">{{ t('pen.myPen') }}</h3>
    <div class="pen-settings__row">
      <span class="pen-settings__label">
        {{ t('pen.brand') }}
        <small class="pen-settings__hint">{{ t('pen.brandHint') }}</small>
      </span>
      <Select v-model="brand" :options="brands" :label="t('pen.brand')" />
    </div>
    <div class="pen-settings__row">
      <span>{{ t('pen.buttonCount') }}</span>
      <Select v-model="count" :options="counts" :label="t('pen.buttonCount')" />
    </div>
    <div class="pen-settings__row">
      <span>{{ t('pen.hasEraser') }}</span>
      <Toggle
        :pressed="pen.hasEraser"
        :label="t('pen.hasEraser')"
        data-testid="pen-has-eraser"
        @update:pressed="preferences.setPen(withEraserEnd(pen, $event))"
      >
        {{ t(pen.hasEraser ? 'preferences.on' : 'preferences.off') }}
      </Toggle>
    </div>

    <h3 class="pen-settings__title">{{ t('pen.buttons') }}</h3>
    <PenDiagram :buttons="pen.buttons.length" :has-eraser="pen.hasEraser" :active="active" />
    <div class="pen-settings__row" data-testid="pen-input-tip">
      <span>{{ t('pen.tip') }}</span>
      <Select v-model="tip" :options="tipActions" :label="t('pen.tip')" />
    </div>
    <div
      v-for="(_code, index) in pen.buttons"
      :key="index"
      class="pen-settings__row"
      :data-testid="`pen-input-side${index + 1}`"
    >
      <span>{{ t('pen.side', { number: index + 1 }) }}</span>
      <Select
        :model-value="pen.side[index]!"
        :options="actions"
        :label="t('pen.side', { number: index + 1 })"
        @update:model-value="setSide(index, $event as PenAction)"
      />
    </div>
    <div v-if="pen.hasEraser" class="pen-settings__row" data-testid="pen-input-eraser">
      <span>{{ t('pen.eraser') }}</span>
      <Select v-model="eraser" :options="actions" :label="t('pen.eraser')" />
    </div>

    <h3 class="pen-settings__title">{{ t('pen.test') }}</h3>
    <PenTester :pen="pen" @active="active = $event" @detected="detected" />
    <p class="pen-settings__hint">{{ t('pen.missingHint') }}</p>

    <div class="pen-settings__row">
      <span>{{ t('ink.pressure') }}</span>
      <Toggle v-model:pressed="ink.pressure" :label="t('ink.pressure')">
        {{ t(ink.pressure ? 'preferences.on' : 'preferences.off') }}
      </Toggle>
    </div>
    <div>
      <Button size="sm" @click="restore">{{ t('pen.restore') }}</Button>
    </div>
  </div>
</template>

<style scoped>
.pen-settings {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.pen-settings__title {
  font-size: var(--text-md);
}

.pen-settings__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.pen-settings__label {
  display: flex;
  flex-direction: column;
}

.pen-settings__hint {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}
</style>
