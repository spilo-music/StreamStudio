<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { StreamSettings } from '@Renderer/Models/SettingsModel'

const model = defineModel<StreamSettings>({ required: true })

const protocols = [
  { label: 'Custom RTMP', value: 'Rtmp' },
  { label: 'Custom SRT', value: 'Srt' }
]
</script>

<template>
  <SettingsSection title="Service">
    <SettingsRow label="Service">
      <Select
        v-model="model.protocol"
        :options="protocols"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
    <SettingsRow label="Server">
      <InputText v-model="model.url" fluid autocomplete="off" />
    </SettingsRow>
    <SettingsRow label="Stream key" hint="Kept in memory only">
      <Password
        v-model="model.key"
        class="w-full"
        input-class="w-full"
        fluid
        toggle-mask
        :feedback="false"
        autocomplete="off"
      />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Encoding">
    <SettingsRow label="Video bitrate" hint="Kbps">
      <InputNumber
        v-model="model.bitrateKbps"
        fluid
        :min="100"
        :max="100000"
        :step="100"
        :use-grouping="false"
      />
    </SettingsRow>
  </SettingsSection>
</template>
