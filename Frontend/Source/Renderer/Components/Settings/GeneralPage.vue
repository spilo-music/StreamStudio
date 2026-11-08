<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { GeneralSettings } from '@Renderer/Models/SettingsModel'

const model = defineModel<GeneralSettings>({ required: true })
const emit = defineEmits<{ autoSettings: [] }>()
const captureOptions = [
  { label: 'Automatic', value: 'Auto' },
  { label: 'Always', value: 'Always' },
  { label: 'Never', value: 'Never' }
]
const languages = ['English', 'Magyar', 'Deutsch', 'Español', 'Français']
</script>

<template>
  <SettingsSection title="General">
    <SettingsRow label="Language">
      <Select v-model="model.language" :options="languages" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Automatic settings">
    <SettingsRow
      label="Best settings for this computer"
      hint="Tests your internet and hardware, then picks bitrate, resolution, frame rate and encoder"
      tag="div"
    >
      <Button label="Run Auto Settings" size="small" @click="emit('autoSettings')" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Output">
    <SettingsRow label="Confirm stop streaming">
      <ToggleSwitch v-model="model.confirmStopStreaming" />
    </SettingsRow>
    <SettingsRow label="Confirm on exit">
      <ToggleSwitch v-model="model.confirmExit" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Interface">
    <SettingsRow label="Animations" hint="Turn off on slower computers">
      <ToggleSwitch v-model="model.animations" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="System">
    <SettingsRow
      label="Hide from screen capture"
      hint="Automatic hides the window only while a Display Capture is visible. Screenshots of the window are blocked while hidden"
    >
      <Select
        v-model="model.captureProtection"
        :options="captureOptions"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
    <SettingsRow label="Show tray icon">
      <ToggleSwitch v-model="model.showTrayIcon" />
    </SettingsRow>
    <SettingsRow label="Check for updates">
      <ToggleSwitch v-model="model.checkForUpdates" />
    </SettingsRow>
  </SettingsSection>
</template>
