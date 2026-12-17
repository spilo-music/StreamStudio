<script setup lang="ts">
import { capture } from '@Renderer/Services/NativeStudio'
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
const FloorDb = -60
const ScaleTicks = [0, -6, -12, -18, -24, -30, -36, -42, -48, -54, -60]

function tickPercent(db: number): number {
  return Math.min(100, Math.max(0, ((db - FloorDb) / -FloorDb) * 100))
}

const peakDb = computed(() => props.level?.peakDb ?? SilenceDb)
const rmsDb = computed(() => props.level?.rmsDb ?? SilenceDb)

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

const statusLabel = computed(() => (props.channel.muted ? t('MUTED') : t('ACTIVE')))

function handleChange(value: number | number[]): void {
  emit('volume', (Array.isArray(value) ? (value[0] ?? 0) : value) / 100)
}
</script>

<template>
  <div
    class="mixer-strip flex h-full w-36 shrink-0 flex-col items-center gap-1 rounded-lg bg-surface-raised px-2 pb-2 pt-1.5"
    :class="props.channel.muted ? 'is-muted' : ''"
  >
    <div class="flex w-full items-baseline justify-between gap-1">
      <span class="truncate text-[11px] font-semibold" :title="props.channel.name">{{
        props.channel.name
      }}</span>
      <span class="shrink-0 font-mono text-2xs tabular-nums" :class="readoutTone">{{
        readout
      }}</span>
    </div>
    <span
      class="w-full truncate text-left text-[9px] font-bold uppercase tracking-wide"
      :class="props.channel.muted ? 'text-status-live' : 'text-primary'"
      >{{ statusLabel }}</span
    >
    <div class="mixer-strip-divider" />
    <div class="flex min-h-0 flex-1 items-stretch gap-2.5 py-1.5">
      <Slider
        class="mixer-fader"
        orientation="vertical"
        :model-value="percent"
        :min="0"
        :max="200"
        :aria-label="t('{name} volume', { name: props.channel.name })"
        @update:model-value="handleChange"
      />
      <AudioLevelMeter vertical class="w-2.5" :peak-db="peakDb" :rms-db="rmsDb" />
      <div class="relative w-5 shrink-0 text-[7px] leading-none text-content-muted">
        <span
          v-for="tick in ScaleTicks"
          :key="tick"
          class="absolute left-0 tabular-nums"
          :style="{ bottom: `calc(${tickPercent(tick)}% - 3px)` }"
          >{{ tick }}</span
        >
      </div>
    </div>
    <div class="flex items-center gap-1">
      <Button
        class="mixer-icon mixer-mute"
        text
        size="small"
        severity="secondary"
        :class="props.channel.muted ? 'is-active' : ''"
        :aria-label="props.channel.muted ? t('Unmute') : t('Mute')"
        @click="emit('toggleMute')"
      >
        <VolumeX v-if="props.channel.muted" :size="13" />
        <Volume2 v-else :size="13" />
      </Button>
      <Button
        class="mixer-icon mixer-monitor"
        :disabled="!capture.encoding.value || !capture.enabled.has(props.channel.name)"
        title="Monitor this input during recording or streaming. Use headphones to prevent feedback."
        text
        size="small"
        severity="secondary"
        :class="props.channel.monitoring ? 'is-active' : ''"
        :aria-label="props.channel.monitoring ? t('Stop listening') : t('Listen to this source')"
        :aria-pressed="props.channel.monitoring"
        @click="emit('toggleMonitoring')"
      >
        <Headphones :size="13" />
      </Button>
      <Button
        class="mixer-icon mixer-settings"
        text
        size="small"
        severity="secondary"
        :class="props.tuned ? 'is-active' : ''"
        :aria-label="t('Settings for {name}', { name: props.channel.name })"
        :title="props.tuned ? t('Audio settings (filters or delay are on)') : t('Audio settings')"
        @click="emit('openSettings')"
      >
        <Settings :size="13" />
      </Button>
    </div>
  </div>
</template>
