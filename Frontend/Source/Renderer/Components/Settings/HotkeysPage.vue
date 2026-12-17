<script setup lang="ts">
import HotkeyField from '@Renderer/Components/Settings/HotkeyField.vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { HotkeyLabels } from '@Renderer/Models/SettingsModel'
import type { HotkeyAction } from '@Renderer/Models/SettingsModel'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<Record<HotkeyAction, string>>({ required: true })

const actions = Object.keys(HotkeyLabels) as HotkeyAction[]
</script>

<template>
  <SettingsSection :title="t('Hotkeys')">
    <SettingsRow v-for="action in actions" :key="action" :label="t(HotkeyLabels[action])">
      <HotkeyField v-model="model[action]" :aria-label="t(HotkeyLabels[action])" />
    </SettingsRow>
  </SettingsSection>
</template>
