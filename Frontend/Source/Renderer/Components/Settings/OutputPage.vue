<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { OutputSettings } from '@Renderer/Models/SettingsModel'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<OutputSettings>({ required: true })

const encoders = [
  { label: t('Automatic (best available)'), value: 'Auto' },
  { label: t('Software (x264)'), value: 'X264' },
  { label: t('NVIDIA NVENC H.264'), value: 'Nvenc' },
  { label: t('AMD AMF H.264'), value: 'Amf' }
]
const audioBitrates = [96, 128, 160, 192, 256, 320]
const formats = ['mkv', 'mp4', 'mov', 'flv', 'ts']
const qualities = [
  { label: t('High Quality'), value: 'High Quality' },
  { label: t('Indistinguishable Quality'), value: 'Indistinguishable Quality' }
]
</script>

<template>
  <SettingsSection :title="t('Streaming')">
    <SettingsRow :label="t('Video encoder')">
      <Select
        v-model="model.encoder"
        :options="encoders"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
    <SettingsRow :label="t('Audio bitrate')" :hint="t('Kbps')">
      <Select v-model="model.audioBitrateKbps" :options="audioBitrates" fluid />
    </SettingsRow>
    <SettingsRow :label="t('Keyframe interval')" :hint="t('Seconds, 0 = auto')">
      <InputNumber v-model="model.keyframeIntervalSeconds" fluid :min="0" :max="10" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Recording')">
    <SettingsRow :label="t('Recording folder')" :hint="t('Relative folders are created in Videos')">
      <InputText v-model="model.recordingPath" fluid autocomplete="off" />
    </SettingsRow>
    <SettingsRow :label="t('Recording format')">
      <Select v-model="model.recordingFormat" :options="formats" fluid />
    </SettingsRow>
    <SettingsRow
      :label="t('Recording quality')"
      :hint="t('Constant quality: sharper than a fixed bitrate, larger files')"
    >
      <Select
        v-model="model.recordingQuality"
        :options="qualities"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Reconnect')">
    <SettingsRow :label="t('Automatically reconnect')">
      <ToggleSwitch v-model="model.reconnect" />
    </SettingsRow>
    <SettingsRow :label="t('Retry delay')" :hint="t('Seconds')">
      <InputNumber
        v-model="model.reconnectDelaySeconds"
        fluid
        :min="1"
        :max="600"
        :disabled="!model.reconnect"
      />
    </SettingsRow>
    <SettingsRow :label="t('Maximum retries')">
      <InputNumber
        v-model="model.reconnectMaxRetries"
        fluid
        :min="1"
        :max="1000"
        :disabled="!model.reconnect"
      />
    </SettingsRow>
  </SettingsSection>
</template>
