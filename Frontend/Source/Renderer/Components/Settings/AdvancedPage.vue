<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { ProcessPriorities } from '@Common/AppPreferences'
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

const priorities = [...ProcessPriorities]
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
</template>
