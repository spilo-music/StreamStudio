<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import Slider from 'primevue/slider'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, onMounted } from 'vue'
import { FilterDescriptions, filterByKind, numericValue } from '@Renderer/Services/AudioFilters'
import type { FilterDescription, FilterKind } from '@Renderer/Services/AudioFilters'
import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { t } from '@Renderer/Services/I18n'

const props = defineProps<{ channel: string }>()

const audio = useAudioStore()
const filters = computed(() => audio.filters[props.channel] ?? [])
const methods = [
  { label: t('RNNoise (best quality)'), value: 'rnnoise' },
  { label: t('Speex (lighter on the processor)'), value: 'speex' }
]

onMounted(() => {
  void audio.loadFilters(props.channel)
})

function enabled(kind: FilterKind): boolean {
  return filterByKind(filters.value, kind)?.enabled ?? false
}

function toggle(kind: FilterKind, value: boolean): void {
  audio.setFilter(props.channel, kind, value, {})
}

function sliderValue(kind: FilterKind, key: string): number {
  return numericValue(filterByKind(filters.value, kind), key)
}

function change(description: FilterDescription, key: string, value: number | number[]): void {
  const amount = Array.isArray(value) ? (value[0] ?? 0) : value
  audio.setFilter(props.channel, description.kind, enabled(description.kind), { [key]: amount })
}

function method(): string {
  const values = filterByKind(filters.value, 'noise_suppress')?.values
  if (typeof values === 'object' && values !== null && !Array.isArray(values)) {
    const current = (values as Record<string, unknown>)['method']
    return typeof current === 'string' ? current : 'rnnoise'
  }
  return 'rnnoise'
}

function changeMethod(value: string): void {
  audio.setFilter(props.channel, 'noise_suppress', enabled('noise_suppress'), { method: value })
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <p class="text-2xs text-content-muted">
        {{
          t(
            'Filters work on this sound before it is mixed into the stream. Turn them on while you talk and listen with the headphone button.'
          )
        }}
      </p>
      <div class="flex shrink-0 gap-2">
        <Button
          size="small"
          :label="t('Recommended voice')"
          @click="audio.applyVoicePreset(channel)"
        />
        <Button
          size="small"
          severity="secondary"
          :label="t('All off')"
          @click="audio.disableFilters(channel)"
        />
      </div>
    </div>
    <div
      v-for="description in FilterDescriptions"
      :key="description.kind"
      class="rounded-md bg-surface-raised px-3 py-2"
    >
      <label class="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span class="block font-medium">{{ t(description.title) }}</span>
          <span class="block text-2xs text-content-muted">{{ t(description.hint) }}</span>
        </span>
        <ToggleSwitch
          :model-value="enabled(description.kind)"
          :aria-label="description.title"
          @update:model-value="(value: boolean) => toggle(description.kind, value)"
        />
      </label>
      <div v-if="enabled(description.kind)" class="mt-2 flex flex-col gap-2">
        <Select
          v-if="description.kind === 'noise_suppress'"
          size="small"
          fluid
          option-label="label"
          option-value="value"
          :options="methods"
          :model-value="method()"
          :aria-label="t('Noise suppression method')"
          @update:model-value="changeMethod"
        />
        <div
          v-for="slider in description.sliders"
          :key="slider.key"
          class="flex items-center gap-3"
        >
          <span class="w-28 shrink-0 text-2xs text-content-secondary">{{ t(slider.label) }}</span>
          <Slider
            class="flex-1"
            :model-value="sliderValue(description.kind, slider.key)"
            :min="slider.min"
            :max="slider.max"
            :step="slider.step"
            :aria-label="`${description.title} ${slider.label}`"
            @update:model-value="(value) => change(description, slider.key, value)"
          />
          <span class="w-16 text-right font-mono text-2xs tabular-nums text-content-muted"
            >{{ sliderValue(description.kind, slider.key) }} {{ slider.unit }}</span
          >
        </div>
      </div>
    </div>
  </div>
</template>
