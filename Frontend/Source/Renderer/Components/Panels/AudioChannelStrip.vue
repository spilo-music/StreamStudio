<script setup lang="ts">
import { Headphones, Settings, Volume2, VolumeX } from 'lucide-vue-next'
import Button from 'primevue/button'
import Slider from 'primevue/slider'
import { computed } from 'vue'
import type { AudioChannelInfo, AudioLevel } from '@Protocol/ProtocolTypes'
import AudioLevelMeter from '@Renderer/Components/Panels/AudioLevelMeter.vue'
import { t } from '@Renderer/Services/I18n'

const props = defineProps<{
  channel: AudioChannelInfo
  level: AudioLevel | undefined
  tuned: boolean
}>()

const emit = defineEmits<{
  volume: [volume: number]
  toggleMute: []
  toggleMonitoring: []
  openSettings: []
}>()

const SilenceDb = -100

const peakDb = computed(() => props.level?.peakDb ?? SilenceDb)
const rmsDb = computed(() => props.level?.rmsDb ?? SilenceDb)

const gainLabel = computed(() => {
  if (props.channel.volume <= 0) {
    return '-inf dB'
  }
  const gain = 20 * Math.log10(props.channel.volume)
  return `${gain > -0.05 ? '0.0' : gain.toFixed(1)} dB`
})

const readout = computed(() => {
  if (props.channel.muted || peakDb.value <= -60) {
    return '-inf'
  }
  return peakDb.value.toFixed(1)
})

const readoutTone = computed(() => {
  if (props.channel.muted || peakDb.value <= -60) {
    return 'text-content-muted'
  }
  if (peakDb.value >= -9) {
    return peakDb.value >= -1 ? 'text-status-live' : 'text-status-warning'
  }
  return 'text-content-primary'
})

const percent = computed(() => Math.round(props.channel.volume * 100))

function handleChange(value: number | number[]): void {
  emit('volume', (Array.isArray(value) ? (value[0] ?? 0) : value) / 100)
}
</script>

<template>
  <div
    class="min-w-[14rem] flex-1 shrink-0 rounded-md bg-surface-raised px-2.5 py-1.5"
    :class="props.channel.muted ? 'opacity-60' : ''"
  >
    <div class="mb-1 flex items-baseline justify-between gap-3">
      <span class="truncate text-[12px] font-medium">{{ props.channel.name }}</span>
      <span class="font-mono text-2xs tabular-nums" :class="readoutTone">{{ readout }} dB</span>
    </div>
    <AudioLevelMeter :peak-db="peakDb" :rms-db="rmsDb" />
    <div class="mt-0.5 flex items-center gap-1.5">
      <Button
        class="mixer-icon"
        text
        size="small"
        severity="secondary"
        :class="props.channel.muted ? '!text-status-live' : ''"
        :aria-label="props.channel.muted ? t('Unmute') : t('Mute')"
        @click="emit('toggleMute')"
      >
        <VolumeX v-if="props.channel.muted" :size="14" />
        <Volume2 v-else :size="14" />
      </Button>
      <Button
        class="mixer-icon"
        text
        size="small"
        severity="secondary"
        :class="props.channel.monitoring ? '!text-primary' : ''"
        :aria-label="props.channel.monitoring ? t('Stop listening') : t('Listen to this source')"
        :aria-pressed="props.channel.monitoring"
        @click="emit('toggleMonitoring')"
      >
        <Headphones :size="14" />
      </Button>
      <Button
        class="mixer-icon"
        text
        size="small"
        severity="secondary"
        :class="props.tuned ? '!text-primary' : ''"
        :aria-label="t('Settings for {name}', { name: props.channel.name })"
        :title="props.tuned ? t('Audio settings (filters or delay are on)') : t('Audio settings')"
        @click="emit('openSettings')"
      >
        <Settings :size="14" />
      </Button>
      <Slider
        class="flex-1"
        :model-value="percent"
        :min="0"
        :max="100"
        :aria-label="t('{name} volume', { name: props.channel.name })"
        @update:model-value="handleChange"
      />
      <span class="w-12 text-right font-mono text-[10px] tabular-nums text-content-muted">{{
        gainLabel
      }}</span>
    </div>
  </div>
</template>
