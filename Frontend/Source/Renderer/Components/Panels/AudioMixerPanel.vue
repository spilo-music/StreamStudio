<script setup lang="ts">
import { SlidersVertical } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import AudioChannelStrip from '@Renderer/Components/Panels/AudioChannelStrip.vue'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

const audioStore = useAudioStore()
const ui = useUiStore()
const { channels, devices, levels } = storeToRefs(audioStore)
</script>

<template>
  <WidgetCard title="Audio Mixer" :icon="SlidersVertical">
    <div
      v-if="channels.length > 0"
      class="mixer-strips flex min-h-0 flex-1 items-stretch gap-1.5 px-2 pb-2"
    >
      <AudioChannelStrip
        v-for="channel in channels"
        :key="channel.name"
        :channel="channel"
        :level="levels[channel.name]"
        :devices="devices.filter((device) => device.kind === channel.kind)"
        :filters-active="audioStore.filtersActive(channel.name)"
        @volume="(volume) => audioStore.setVolume(channel.name, volume)"
        @toggle-mute="audioStore.toggleMuted(channel.name)"
        @toggle-monitoring="audioStore.toggleMonitoring(channel.name)"
        @open-filters="ui.openAudioFilters(channel.name)"
        @sync-offset="(offsetMs) => audioStore.setSyncOffset(channel.name, offsetMs)"
        @device="(deviceId) => audioStore.setDevice(channel.name, deviceId)"
        @devices-requested="audioStore.loadDevices()"
      />
    </div>
    <p v-else class="p-4 text-center text-content-muted">No audio sources</p>
  </WidgetCard>
</template>
