<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { AdvancedSettings } from '@Renderer/Models/SettingsModel'
import { useUiStore } from '@Renderer/Stores/UiStore'

const model = defineModel<AdvancedSettings>({ required: true })
const ui = useUiStore()

async function copyReport(): Promise<void> {
  try {
    await window.desktop.copyDiagnostics()
    ui.notify('The report is copied. Paste it where you report the problem.', 'info')
  } catch (error) {
    ui.reportError(error)
  }
}

const priorities = ['High', 'Above Normal', 'Normal', 'Below Normal', 'Idle']
const colorFormats = ['NV12', 'I420', 'I444', 'P010', 'I010', 'P216', 'P416', 'RGB']
const colorSpaces = ['709', '601', '2100 (PQ)', '2100 (HLG)', 'sRGB']
const addresses = ['Default']
</script>

<template>
  <SettingsSection title="General">
    <SettingsRow label="Process priority">
      <Select v-model="model.processPriority" :options="priorities" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Diagnostics">
    <SettingsRow
      label="Problem report"
      hint="Copies the app and computer details and the latest backend log. Passwords, tokens and stream keys are left out, and nothing is sent anywhere"
      tag="div"
    >
      <Button label="Copy report" size="small" severity="secondary" @click="copyReport" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Video">
    <SettingsRow label="Color format">
      <Select v-model="model.colorFormat" :options="colorFormats" fluid />
    </SettingsRow>
    <SettingsRow label="Color space">
      <Select v-model="model.colorSpace" :options="colorSpaces" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Network">
    <SettingsRow label="Bind to IP">
      <Select v-model="model.bindAddress" :options="addresses" fluid />
    </SettingsRow>
    <SettingsRow label="Dynamically change bitrate">
      <ToggleSwitch v-model="model.dynamicBitrate" />
    </SettingsRow>
  </SettingsSection>
</template>
