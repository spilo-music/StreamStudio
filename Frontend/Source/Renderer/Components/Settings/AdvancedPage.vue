<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { ProcessPriorities } from '@Common/AppPreferences'
import type { AdvancedSettings } from '@Renderer/Models/SettingsModel'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<AdvancedSettings>({ required: true })
const ui = useUiStore()

async function copyReport(): Promise<void> {
  try {
    await ui.services.desktop.copyDiagnostics()
    ui.notify(t('The report is copied. Paste it where you report the problem.'), 'info')
  } catch (error) {
    ui.reportError(error)
  }
}

const priorities = ProcessPriorities.map((value) => ({ label: t(value), value }))
</script>

<template>
  <SettingsSection :title="t('General')">
    <SettingsRow
      label="Media priority"
      hint="Applies to new rendering, decoding and encoding threads on macOS."
    >
      <Select
        v-model="model.processPriority"
        :options="priorities"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Diagnostics')">
    <SettingsRow
      :label="t('Problem report')"
      :hint="
        t(
          'Copies the app version, platform, CPU architecture and output status. No settings, logs or credentials are included.'
        )
      "
      tag="div"
    >
      <Button :label="t('Copy report')" size="small" severity="secondary" @click="copyReport" />
    </SettingsRow>
  </SettingsSection>
</template>
