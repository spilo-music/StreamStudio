<script setup lang="ts">
import { capture } from '../../Services/NativeStudio'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import DestinationBadge from '@Renderer/Components/Common/DestinationBadge.vue'
import StreamHealthIndicator from '@Renderer/Components/Panels/StreamHealthIndicator.vue'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { t } from '@Renderer/Services/I18n'

const { stats } = storeToRefs(useConnectionStore())
const { streamState, destinations } = storeToRefs(useOutputStore())
const settings = useSettingsStore()

const chips = computed(() =>
  destinations.value
    .filter((item) => item.state !== 'Stopped')
    .map((item) => {
      const config = settings.current.stream.destinations.find((entry) => entry.id === item.id)
      return {
        id: item.id,
        kind: config?.kind ?? 'custom',
        name: config?.name ?? item.id,
        state: item.state,
        reason: item.reason,
        tone:
          item.state === 'Live'
            ? 'bg-status-success'
            : item.state === 'Failed'
              ? 'bg-status-danger'
              : 'bg-status-warning'
      }
    })
)
const motion = useMotion()
const badgeElement = ref<HTMLElement | null>(null)

watch(streamState, () => {
  if (badgeElement.value !== null) {
    motion.pop(badgeElement.value)
  }
})

const badge = computed(() => {
  switch (streamState.value) {
    case 'Live':
      return { label: t('LIVE'), classes: 'bg-status-live text-white' }
    case 'Starting':
    case 'Reconnecting':
    case 'Stopping':
      return { label: streamState.value.toUpperCase(), classes: 'bg-status-warning text-black' }
    case 'Failed':
      return { label: t('FAILED'), classes: 'bg-status-danger text-white' }
    default:
      return { label: t('OFFLINE'), classes: 'bg-content-primary text-black' }
  }
})

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.floor(totalSeconds % 60)
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

const cells = computed(() => {
  const snapshot = stats.value
  return [
    { label: t('Uptime'), value: snapshot ? formatDuration(snapshot.uptimeSeconds) : '-' },
    { label: t('FPS'), value: snapshot ? snapshot.fps.toFixed(1) : '-' },
    {
      label: t('Bitrate'),
      value: capture.rate.value
        ? String(capture.rate.value) + ' kb/s'
        : snapshot
          ? `${snapshot.bitrateKbps.toFixed(0)} kb/s`
          : '-'
    },
    { label: t('Dropped'), value: snapshot ? String(snapshot.droppedFrames) : '-' },
    { label: t('CPU'), value: snapshot ? `${snapshot.cpuUsagePercent.toFixed(0)} %` : '-' }
  ]
})
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center gap-5 overflow-hidden px-2">
    <span
      ref="badgeElement"
      class="shrink-0 rounded-md px-2 py-0.5 text-2xs font-bold tracking-wide"
      :class="badge.classes"
      >{{ badge.label }}</span
    >
    <StreamHealthIndicator />
    <div v-for="cell in cells" :key="cell.label" class="flex shrink-0 items-baseline gap-1.5">
      <span class="text-2xs text-content-muted">{{ cell.label }}</span>
      <span class="whitespace-nowrap text-[13px] font-semibold tabular-nums">{{ cell.value }}</span>
    </div>
    <div class="ml-auto flex shrink-0 items-center gap-1.5">
      <span
        v-for="chip in chips"
        :key="chip.id"
        class="flex items-center gap-1.5 rounded-md bg-surface-raised px-2 py-1 text-2xs"
        :title="chip.reason === '' ? chip.state : chip.reason"
      >
        <DestinationBadge :kind="chip.kind" :size="16" />
        {{ chip.name }}
        <span class="h-1.5 w-1.5 rounded-full" :class="chip.tone" />
      </span>
    </div>
  </div>
</template>
