<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { assessHealth, sparklinePoints } from '@Renderer/Services/StreamHealth'
import type { HealthLevel } from '@Renderer/Services/StreamHealth'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { t } from '@Renderer/Services/I18n'

const { health } = storeToRefs(useConnectionStore())
const settings = useSettingsStore()

const destinationCount = computed(() =>
  Math.max(1, settings.current.stream.destinations.filter((entry) => entry.enabled).length)
)
const report = computed(() =>
  assessHealth(health.value, {
    bitrateKbps: settings.current.stream.bitrateKbps * destinationCount.value,
    fps: settings.current.video.fps
  })
)

const tones: Record<HealthLevel, string> = {
  waiting: 'bg-content-muted',
  excellent: 'bg-status-success',
  good: 'bg-status-success',
  poor: 'bg-status-warning',
  bad: 'bg-status-danger'
}

const points = computed(() =>
  sparklinePoints(
    health.value.slice(-60).map((sample) => sample.bitrateKbps),
    72,
    16
  )
)

const title = computed(() => {
  const current = report.value
  const lines = [t('Stream health: {label}', { label: current.label })]
  if (current.level !== 'waiting') {
    lines.push(
      t('Frames lost on the network: {value} %', { value: current.networkDropPercent.toFixed(1) }),
      t('Frames skipped by the computer: {value} %', { value: current.lagPercent.toFixed(1) })
    )
  }
  return [...lines, ...current.tips].join('\n')
})
</script>

<template>
  <div v-if="health.length > 0" class="flex shrink-0 items-center gap-2" :title="title">
    <span class="h-2 w-2 rounded-full" :class="tones[report.level]" />
    <span class="text-[13px] font-semibold">{{ report.label }}</span>
    <svg
      v-if="points !== ''"
      width="72"
      height="16"
      viewBox="0 0 72 16"
      class="text-content-muted"
      aria-hidden="true"
    >
      <polyline :points="points" fill="none" stroke="currentColor" stroke-width="1.2" />
    </svg>
  </div>
</template>
