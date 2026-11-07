<script setup lang="ts">
import HotkeyField from '@Renderer/Components/Settings/HotkeyField.vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { HotkeyLabels } from '@Renderer/Models/SettingsModel'
import type { HotkeyAction } from '@Renderer/Models/SettingsModel'

const model = defineModel<Record<HotkeyAction, string>>({ required: true })

const actions = Object.keys(HotkeyLabels) as HotkeyAction[]
</script>

<template>
  <SettingsSection title="Streaming and recording">
    <SettingsRow v-for="action in actions" :key="action" :label="HotkeyLabels[action]">
      <HotkeyField v-model="model[action]" />
    </SettingsRow>
  </SettingsSection>
</template>
