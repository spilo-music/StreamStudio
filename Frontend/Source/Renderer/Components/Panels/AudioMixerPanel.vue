<script setup lang="ts">
import { SlidersVertical } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import AudioChannelStrip from '@Renderer/Components/Panels/AudioChannelStrip.vue'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const audioStore = useAudioStore()
const ui = useUiStore()
const { channels, levels } = storeToRefs(audioStore)
</script>

<template>
  <WidgetCard :title="t('Audio Mixer')" :icon="SlidersVertical">
    <div v-if="channels.length > 0" class="mixer-strips flex min-h-0 flex-1 gap-1.5 px-2 pb-2">
      <AudioChannelStrip
        v-for="channel in channels"
        :key="channel.name"
        :channel="channel"
        :level="levels[channel.name]"
        :tuned="audioStore.filtersActive(channel.name) || channel.syncOffsetMs > 0"
        @volume="(volume) => audioStore.setVolume(channel.name, volume)"
        @toggle-mute="audioStore.toggleMuted(channel.name)"
        @toggle-monitoring="audioStore.toggleMonitoring(channel.name)"
        @open-settings="ui.openAudioChannel(channel.name)"
      />
    </div>
    <p v-else class="p-4 text-center text-content-muted">{{ t('No audio sources') }}</p>
  </WidgetCard>
</template>
