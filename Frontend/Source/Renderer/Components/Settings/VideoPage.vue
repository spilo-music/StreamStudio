<script setup lang="ts">
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { VideoSettings } from '@Renderer/Models/SettingsModel'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<VideoSettings>({ required: true })

const resolutions = [
  '3840x2160',
  '2560x1440',
  '1920x1080',
  '1600x900',
  '1366x768',
  '1280x720',
  '854x480',
  '640x360'
]
const filters = ['Standard', 'High quality']
const frameRates = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]
const previewScalings = [
  { label: t('Fill (cover the preview)'), value: 'Fill' },
  { label: t('Fit (show the whole canvas)'), value: 'Fit' }
]
</script>

<template>
  <SettingsSection :title="t('Canvas')">
    <p class="mb-2 text-xs text-content-muted">
      Both outputs fit the same scene and use one frame rate. Changes apply at the next session.
    </p>
    <SettingsRow :label="t('Stream resolution')" hint="Even dimensions from 320×180 to 3840×2160">
      <input
        v-model.trim="model.outputResolution"
        aria-label="Stream resolution"
        list="Resolutions"
        class="w-full rounded border border-border bg-transparent px-2 py-1"
      />
      <datalist id="Resolutions">
        <option v-for="size in resolutions" :key="size" :value="size" />
      </datalist>
    </SettingsRow>
    <SettingsRow label="Recording resolution" hint="Leave blank to follow the stream size">
      <input
        v-model.trim="model.recordingResolution"
        aria-label="Recording resolution"
        :placeholder="model.outputResolution"
        list="Resolutions"
        class="w-full rounded border border-border bg-transparent px-2 py-1"
      />
    </SettingsRow>
    <SettingsRow :label="t('Downscale filter')">
      <Select v-model="model.downscaleFilter" :options="filters" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Preview')">
    <SettingsRow
      :label="t('Preview scaling')"
      :hint="t('Fill crops the edges to cover the whole preview')"
    >
      <Select
        v-model="model.previewScaling"
        :aria-label="t('Preview scaling')"
        :options="previewScalings"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Frame rate')">
    <SettingsRow :label="t('FPS')" hint="Whole FPS or 23.976, 29.97, 59.94">
      <input
        v-model.number="model.fps"
        type="number"
        min="1"
        max="120"
        step="any"
        aria-label="FPS"
        list="FrameRates"
        class="w-full rounded border border-border bg-transparent px-2 py-1"
      />
      <datalist id="FrameRates">
        <option v-for="rate in frameRates" :key="rate" :value="rate" />
      </datalist>
    </SettingsRow>
  </SettingsSection>
</template>
