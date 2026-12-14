<script setup lang="ts">
/**
 * Dialog to add a blank page: template, size, paper color, pattern spacing and where it goes.
 * Starts from the options last used in this dialog in this notebook. With `at`, the page goes after
 * that page and the position is not asked.
 */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  MAX_SPACING,
  MIN_SPACING,
  PAGE_TEMPLATES,
  POINTS_PER_MM,
  templateUsesSpacing,
} from '@shared/page-template'
import { Button, ColorSwatchGroup, Dialog, Slider } from '@/components/ui'
import { DEFAULT_BLANK_OPTIONS, type BlankPageOptions, type BlankSize } from '@/lib/blank-pages'
import type { InsertPosition } from '@/lib/import-pages'
import { useNotebookStore } from '@/stores/notebook'
import { usePreferencesStore } from '@/stores/preferences'
import TemplatePreview from './TemplatePreview.vue'

/** Paper colors on offer; the first is the default white. */
const PAPERS = ['#ffffff', '#fff8e1', '#eef4ff', '#eef7ee', '#f1f3f5', '#23272f'] as const
const SIZES: BlankSize[] = ['inherit', 'a4', 'letter']

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{
  /** Index of the page to insert after; `null` lets the user choose. */
  at?: number | null
}>()
const emit = defineEmits<{ added: [index: number] }>()

const { t } = useI18n()
const notebook = useNotebookStore()
const preferences = usePreferencesStore()

const options = ref<BlankPageOptions>({ ...DEFAULT_BLANK_OPTIONS })
const position = ref<InsertPosition>('end')
const asDefault = ref(false)
const adding = ref(false)
const failed = ref(false)

const hasPages = computed(() => (notebook.board?.pages.length ?? 0) > 0)
const spacingApplies = computed(() => templateUsesSpacing(options.value.template))
const paperOptions = computed(() =>
  PAPERS.map((color) => ({ color, label: t(`blank.paper_${color.slice(1)}`) })),
)
const spacingText = (points: number): string =>
  `${Math.round((points / POINTS_PER_MM) * 10) / 10} mm`

async function confirm(): Promise<void> {
  adding.value = true
  failed.value = false
  try {
    const index = await notebook.insertBlankPage(
      { ...options.value },
      hasPages.value ? position.value : 'end',
      { at: props.at ?? undefined, remember: true },
    )
    if (asDefault.value) preferences.setBlankTemplate(options.value.template)
    open.value = false
    if (index !== null) emit('added', index)
  } catch (error) {
    console.error('Could not add the page', error)
    failed.value = true
  } finally {
    adding.value = false
  }
}

watch(open, (isOpen) => {
  if (!isOpen) return
  options.value = { ...notebook.blankPageOptions }
  position.value = hasPages.value ? 'after' : 'end'
  asDefault.value = false
  failed.value = false
})
</script>

<template>
  <Dialog
    v-model:open="open"
    size="lg"
    :title="t('blank.title')"
    :description="t('blank.description')"
    :close-label="t('common.close')"
  >
    <div class="blank" data-testid="blank-dialog">
      <fieldset class="blank__group">
        <legend>{{ t('blank.template') }}</legend>
        <div class="blank__templates">
          <label
            v-for="template in PAGE_TEMPLATES"
            :key="template"
            class="blank__template"
            :class="{ 'blank__template--on': options.template === template }"
          >
            <input
              v-model="options.template"
              class="blank__radio"
              type="radio"
              name="blank-template"
              :value="template"
            />
            <TemplatePreview
              :template="template"
              :background="options.background"
              :spacing="options.spacing"
              :width="80"
            />
            <span>{{ t(`blank.template_${template}`) }}</span>
          </label>
        </div>
        <label class="blank__choice">
          <input v-model="asDefault" type="checkbox" />
          {{ t('blank.setDefault') }}
        </label>
      </fieldset>

      <fieldset class="blank__group">
        <legend>{{ t('blank.size') }}</legend>
        <label v-for="size in SIZES" :key="size" class="blank__choice">
          <input v-model="options.size" type="radio" name="blank-size" :value="size" />
          {{ t(`blank.size_${size}`) }}
        </label>
      </fieldset>

      <div class="blank__row">
        <div class="blank__field">
          <span class="blank__label">{{ t('blank.paper') }}</span>
          <ColorSwatchGroup
            v-model="options.background"
            :options="paperOptions"
            :label="t('blank.paper')"
          />
        </div>
        <div class="blank__field">
          <span class="blank__label">{{ t('blank.spacing') }}</span>
          <Slider
            v-model="options.spacing"
            :label="t('blank.spacing')"
            :min="MIN_SPACING"
            :max="MAX_SPACING"
            :step="1"
            :disabled="!spacingApplies"
            show-value
            :format-value="spacingText"
          />
        </div>
      </div>

      <fieldset v-if="hasPages && at == null" class="blank__group">
        <legend>{{ t('import.position') }}</legend>
        <label
          v-for="value in ['end', 'before', 'after'] as const"
          :key="value"
          class="blank__choice"
        >
          <input v-model="position" type="radio" name="blank-position" :value="value" />
          {{ t(`import.position_${value}`) }}
        </label>
      </fieldset>

      <p v-if="failed" class="blank__failed" role="alert">{{ t('blank.failed') }}</p>
    </div>

    <template #footer>
      <Button variant="ghost" @click="open = false">{{ t('common.cancel') }}</Button>
      <Button :loading="adding" @click="confirm">{{ t('blank.confirm') }}</Button>
    </template>
  </Dialog>
</template>

<style scoped>
.blank {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.blank__group {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  border: 0;
}

.blank__group > legend,
.blank__label {
  width: 100%;
  margin-bottom: var(--space-2);
  padding: 0;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

.blank__templates {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.blank__template {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1-5);
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  color: var(--color-text);
  font-size: var(--text-sm);
  cursor: pointer;
}

.blank__template:hover {
  border-color: var(--color-border-strong);
}

.blank__template--on {
  border-color: var(--color-accent);
  background: var(--color-accent-subtle);
  color: var(--color-accent);
}

.blank__template:focus-within {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

/* The radio stays reachable by keyboard and screen readers, but the card is the control. */
.blank__radio {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.blank__choice {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1-5);
}

.blank__row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--space-4);
}

.blank__field {
  display: flex;
  flex-direction: column;
}

.blank__failed {
  color: var(--color-error);
}
</style>
