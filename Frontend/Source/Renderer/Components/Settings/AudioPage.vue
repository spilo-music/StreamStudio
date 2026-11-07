<script setup lang="ts">
import Select from 'primevue/select'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { AudioSettings } from '@Renderer/Models/SettingsModel'

const model = defineModel<AudioSettings>({ required: true })

const sampleRates = [44100, 48000]
const channels = ['Mono', 'Stereo']
</script>

<template>
  <SettingsSection title="General">
    <SettingsRow label="Sample rate" hint="Hz">
      <Select v-model="model.sampleRate" :options="sampleRates" fluid />
    </SettingsRow>
    <SettingsRow label="Channels">
      <Select v-model="model.channels" :options="channels" fluid />
    </SettingsRow>
  </SettingsSection>
  <p class="px-1 text-2xs text-content-muted">
    Pick the microphone and desktop audio device on each channel of the Audio Mixer.
  </p>
</template>
