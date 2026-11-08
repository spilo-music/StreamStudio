<script setup lang="ts">
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { VideoSettings } from '@Renderer/Models/SettingsModel'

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
  { label: 'Fill (cover the preview)', value: 'Fill' },
  { label: 'Fit (show the whole canvas)', value: 'Fit' }
]
</script>

<template>
  <SettingsSection title="Canvas">
    <SettingsRow label="Base resolution">
      <Select v-model="model.baseResolution" :options="resolutions" fluid />
    </SettingsRow>
    <SettingsRow label="Output resolution">
      <Select v-model="model.outputResolution" :options="resolutions" fluid />
    </SettingsRow>
    <SettingsRow label="Downscale filter">
      <Select v-model="model.downscaleFilter" :options="filters" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Preview">
    <SettingsRow label="Preview scaling" hint="Fill crops the edges to cover the whole preview">
      <Select
        v-model="model.previewScaling"
        :options="previewScalings"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Frame rate">
    <SettingsRow label="FPS">
      <Select v-model="model.fps" :options="frameRates" fluid />
    </SettingsRow>
  </SettingsSection>
</template>
