<script setup lang="ts">
import { recordingProfiles } from '@Renderer/Services/RecordingProfiles'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { OutputSettings } from '@Renderer/Models/SettingsModel'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<OutputSettings>({ required: true })

const audioBitrates = [96, 128, 160, 192, 256, 320]
</script>

<template>
  <SettingsSection :title="t('Streaming')">
    <SettingsRow label="Video encoder" hint="Set the video target and adaptive bitrate in Stream."
      ><span>VideoToolbox H.264</span></SettingsRow
    >
    <SettingsRow :label="t('Audio bitrate')" :hint="t('Kbps')">
      <Select v-model="model.audioBitrateKbps" :options="audioBitrates" fluid />
    </SettingsRow>
    <SettingsRow :label="t('Keyframe interval')" :hint="t('Seconds, 0 = auto')">
      <InputNumber v-model="model.keyframeIntervalSeconds" fluid :min="0" :max="10" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Recording')">
    <SettingsRow label="Recording folder" hint="Inside Movies · MP4 H.264">
      <input
        v-model.trim="model.recordingPath"
        aria-label="Recording folder"
        class="w-full rounded border border-border bg-transparent px-2 py-1"
      />
    </SettingsRow>
    <SettingsRow
      :label="t('Recording quality')"
      :hint="t('Independent video target, applied when you start recording.')"
    >
      <Select
        v-model="model.recordingQuality"
        :options="recordingProfiles"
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
        :max="60"
        :disabled="!model.reconnect"
      />
    </SettingsRow>
    <SettingsRow :label="t('Maximum retries')">
      <InputNumber
        v-model="model.reconnectMaxRetries"
        aria-label="Maximum retries"
        fluid
        :min="1"
        :max="100"
        :disabled="!model.reconnect"
      />
    </SettingsRow>
  </SettingsSection>
</template>
