<script setup lang="ts">
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { GeneralSettings } from '@Renderer/Models/SettingsModel'

const model = defineModel<GeneralSettings>({ required: true })
const languages = ['English', 'Magyar', 'Deutsch', 'Español', 'Français']
</script>

<template>
  <SettingsSection title="General">
    <SettingsRow label="Language">
      <Select v-model="model.language" :options="languages" fluid />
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
      hint="Keeps this window out of Display Capture, so the preview does not show itself"
    >
      <ToggleSwitch v-model="model.hideFromCapture" />
    </SettingsRow>
    <SettingsRow label="Show tray icon">
      <ToggleSwitch v-model="model.showTrayIcon" />
    </SettingsRow>
    <SettingsRow label="Check for updates">
      <ToggleSwitch v-model="model.checkForUpdates" />
    </SettingsRow>
  </SettingsSection>
</template>
