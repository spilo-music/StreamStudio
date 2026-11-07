<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { OutputSettings } from '@Renderer/Models/SettingsModel'

const model = defineModel<OutputSettings>({ required: true })

const encoders = [
  { label: 'Automatic (best available)', value: 'Auto' },
  { label: 'Software (x264)', value: 'X264' },
  { label: 'NVIDIA NVENC H.264', value: 'Nvenc' },
  { label: 'AMD AMF H.264', value: 'Amf' }
]
const audioBitrates = [96, 128, 160, 192, 256, 320]
const formats = ['mkv', 'mp4', 'mov', 'flv', 'ts']
const qualities = ['High Quality', 'Indistinguishable Quality']
</script>

<template>
  <SettingsSection title="Streaming">
    <SettingsRow label="Video encoder">
      <Select
        v-model="model.encoder"
        :options="encoders"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
    <SettingsRow label="Audio bitrate" hint="Kbps">
      <Select v-model="model.audioBitrateKbps" :options="audioBitrates" fluid />
    </SettingsRow>
    <SettingsRow label="Keyframe interval" hint="Seconds, 0 = auto">
      <InputNumber v-model="model.keyframeIntervalSeconds" fluid :min="0" :max="10" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Recording">
    <SettingsRow label="Recording folder" hint="Relative folders are created in Videos">
      <InputText v-model="model.recordingPath" fluid autocomplete="off" />
    </SettingsRow>
    <SettingsRow label="Recording format">
      <Select v-model="model.recordingFormat" :options="formats" fluid />
    </SettingsRow>
    <SettingsRow
      label="Recording quality"
      hint="Constant quality: sharper than a fixed bitrate, larger files"
    >
      <Select v-model="model.recordingQuality" :options="qualities" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Reconnect">
    <SettingsRow label="Automatically reconnect">
      <ToggleSwitch v-model="model.reconnect" />
    </SettingsRow>
    <SettingsRow label="Retry delay" hint="Seconds">
      <InputNumber
        v-model="model.reconnectDelaySeconds"
        fluid
        :min="1"
        :max="600"
        :disabled="!model.reconnect"
      />
    </SettingsRow>
    <SettingsRow label="Maximum retries">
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
