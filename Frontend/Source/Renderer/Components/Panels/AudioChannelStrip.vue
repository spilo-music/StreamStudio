<script setup lang="ts">
import { Headphones, Volume2, VolumeX, WandSparkles } from 'lucide-vue-next'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import Slider from 'primevue/slider'
import { computed } from 'vue'
import type { AudioChannelInfo, AudioDeviceInfo, AudioLevel } from '@Protocol/ProtocolTypes'
import AudioLevelMeter from '@Renderer/Components/Panels/AudioLevelMeter.vue'

const props = defineProps<{
  channel: AudioChannelInfo
  level: AudioLevel | undefined
  devices: AudioDeviceInfo[]
  filtersActive: boolean
}>()

const emit = defineEmits<{
  volume: [volume: number]
  toggleMute: []
  toggleMonitoring: []
  device: [deviceId: string]
  syncOffset: [offsetMs: number]
  openFilters: []
  devicesRequested: []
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

function handleShow(): void {
  emit('devicesRequested')
}

const percent = computed(() => Math.round(props.channel.volume * 100))

function handleOffset(value: number | null): void {
  emit('syncOffset', Math.min(2000, Math.max(0, Math.round(value ?? 0))))
}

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
    <Select
      v-if="props.channel.deviceId !== ''"
      class="mixer-select mb-1.5"
      size="small"
      fluid
      option-label="name"
      option-value="id"
      :model-value="props.channel.deviceId"
      :options="props.devices"
      :aria-label="`${props.channel.name} device`"
      :overlay-style="{ maxWidth: '24rem' }"
      @update:model-value="(value: string) => emit('device', value)"
      @show="handleShow"
    />
    <AudioLevelMeter :peak-db="peakDb" :rms-db="rmsDb" />
    <div class="mt-0.5 flex items-center gap-1.5">
      <Button
        class="mixer-icon"
        text
        size="small"
        severity="secondary"
        :class="props.channel.muted ? '!text-status-live' : ''"
        :aria-label="props.channel.muted ? 'Unmute' : 'Mute'"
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
        :aria-label="props.channel.monitoring ? 'Stop listening' : 'Listen to this source'"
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
        :class="props.filtersActive ? '!text-primary' : ''"
        aria-label="Voice filters"
        title="Voice filters"
        @click="emit('openFilters')"
      >
        <WandSparkles :size="14" />
      </Button>
      <Slider
        class="flex-1"
        :model-value="percent"
        :min="0"
        :max="100"
        :aria-label="`${props.channel.name} volume`"
        @update:model-value="handleChange"
      />
      <span class="w-12 text-right font-mono text-[10px] tabular-nums text-content-muted">{{
        gainLabel
      }}</span>
    </div>
    <div class="mt-1 flex items-center gap-1.5">
      <span
        class="text-[10px] text-content-muted"
        title="Delays this sound so it lines up with the picture"
        >Delay</span
      >
      <InputNumber
        class="mixer-offset"
        size="small"
        suffix=" ms"
        :model-value="props.channel.syncOffsetMs"
        :min="0"
        :max="2000"
        :step="10"
        :aria-label="`${props.channel.name} sync delay`"
        @update:model-value="handleOffset"
      />
    </div>
  </div>
</template>
