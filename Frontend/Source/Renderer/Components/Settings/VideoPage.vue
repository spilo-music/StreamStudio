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
const filters = ['Bilinear', 'Bicubic', 'Lanczos', 'Area']
const frameRates = [24, 25, 30, 48, 50, 60, 120]
const previewScalings = [
  { label: t('Fill (cover the preview)'), value: 'Fill' },
  { label: t('Fit (show the whole canvas)'), value: 'Fit' }
]
</script>

<template>
  <SettingsSection :title="t('Canvas')">
    <p class="mb-2 text-xs text-content-muted">
      macOS currently outputs 1920 × 1080 at 60 FPS. Preview scaling changes only the studio view.
    </p>
    <SettingsRow :label="t('Base resolution')">
      <Select v-model="model.baseResolution" :options="resolutions" fluid />
    </SettingsRow>
    <SettingsRow :label="t('Output resolution')">
      <Select v-model="model.outputResolution" :options="resolutions" fluid />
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
    <SettingsRow :label="t('FPS')">
      <Select v-model="model.fps" :options="frameRates" fluid />
    </SettingsRow>
  </SettingsSection>
</template>
