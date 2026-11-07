<script setup lang="ts">
import { Activity } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'

const { stats } = storeToRefs(useConnectionStore())
const { streamState } = storeToRefs(useOutputStore())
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
      return { label: 'LIVE', classes: 'bg-status-live text-white' }
    case 'Starting':
    case 'Reconnecting':
    case 'Stopping':
      return { label: streamState.value.toUpperCase(), classes: 'bg-status-warning text-black' }
    case 'Failed':
      return { label: 'FAILED', classes: 'bg-status-danger text-white' }
    default:
      return { label: 'OFFLINE', classes: 'bg-content-primary text-black' }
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
    { label: 'Uptime', value: snapshot ? formatDuration(snapshot.uptimeSeconds) : '-' },
    { label: 'FPS', value: snapshot ? snapshot.fps.toFixed(1) : '-' },
    { label: 'Bitrate', value: snapshot ? `${snapshot.bitrateKbps.toFixed(0)} kb/s` : '-' },
    { label: 'Dropped', value: snapshot ? String(snapshot.droppedFrames) : '-' },
    { label: 'CPU', value: snapshot ? `${snapshot.cpuUsagePercent.toFixed(0)} %` : '-' }
  ]
})
</script>

<template>
  <WidgetCard title="Session" :icon="Activity">
    <template #actions>
      <span
        ref="badgeElement"
        class="rounded-md px-2 py-0.5 text-2xs font-bold tracking-wide"
        :class="badge.classes"
        >{{ badge.label }}</span
      >
    </template>
    <div class="grid grid-cols-5 gap-1.5 px-3 pb-3">
      <div
        v-for="cell in cells"
        :key="cell.label"
        class="flex flex-col gap-1 rounded-md bg-surface-raised px-3 py-3"
      >
        <span class="whitespace-nowrap text-[15px] font-semibold tabular-nums">{{
          cell.value
        }}</span>
        <span class="text-2xs text-content-muted">{{ cell.label }}</span>
      </div>
    </div>
  </WidgetCard>
</template>
