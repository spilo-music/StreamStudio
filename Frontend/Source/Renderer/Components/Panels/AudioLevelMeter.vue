<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(defineProps<{ peakDb: number; rmsDb: number; vertical?: boolean }>(), {
  vertical: false
})

const FloorDb = -60
const HoldMilliseconds = 1200
const DecayDbPerSecond = 18
const ticks = [-60, -40, -20, 0]

const holdDb = ref(FloorDb)
let holdUpdatedAt = performance.now()

function toPercent(db: number): number {
  return Math.min(100, Math.max(0, ((db - FloorDb) / -FloorDb) * 100))
}

watch(
  () => props.peakDb,
  (peak) => {
    const now = performance.now()
    if (peak >= holdDb.value) {
      holdDb.value = peak
      holdUpdatedAt = now
      return
    }
    const idle = now - holdUpdatedAt
    if (idle > HoldMilliseconds) {
      const decayed = holdDb.value - (DecayDbPerSecond * (idle - HoldMilliseconds)) / 1000
      holdDb.value = Math.max(peak, decayed, FloorDb)
      holdUpdatedAt = now - HoldMilliseconds
    }
  },
  { immediate: true }
)

const rmsInset = computed(() =>
  props.vertical
    ? `inset(${String(100 - toPercent(props.rmsDb))}% 0 0 0)`
    : `inset(0 ${String(100 - toPercent(props.rmsDb))}% 0 0)`
)
const peakInset = computed(() =>
  props.vertical
    ? `inset(${String(100 - toPercent(props.peakDb))}% 0 0 0)`
    : `inset(0 ${String(100 - toPercent(props.peakDb))}% 0 0)`
)
const holdPosition = computed(() => `${String(toPercent(holdDb.value))}%`)
const showHold = computed(() => holdDb.value > FloorDb + 1)
</script>

<template>
  <div v-if="vertical" class="relative h-full w-full overflow-hidden rounded-sm bg-surface-window">
    <div class="meter-fill-vertical absolute inset-0 opacity-30" :style="{ clipPath: peakInset }" />
    <div class="meter-fill-vertical absolute inset-0" :style="{ clipPath: rmsInset }" />
    <div
      v-if="showHold"
      class="absolute inset-x-0 h-0.5 -translate-y-1/2 bg-white"
      :style="{ bottom: holdPosition }"
    />
  </div>
  <div v-else>
    <div class="relative h-1.5 overflow-hidden rounded-sm bg-surface-window">
      <div class="meter-fill absolute inset-0 opacity-30" :style="{ clipPath: peakInset }" />
      <div class="meter-fill absolute inset-0" :style="{ clipPath: rmsInset }" />
      <div
        v-if="showHold"
        class="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white"
        :style="{ left: holdPosition }"
      />
    </div>
    <div class="relative mt-0.5 h-3 text-[10px] leading-3 text-content-muted">
      <span
        v-for="tick in ticks"
        :key="tick"
        class="absolute -translate-x-1/2 tabular-nums"
        :class="tick === FloorDb ? 'translate-x-0' : ''"
        :style="{ left: `${String(toPercent(tick))}%` }"
        >{{ tick }}</span
      >
    </div>
  </div>
</template>

<style scoped>
.meter-fill {
  background: linear-gradient(
    90deg,
    #53fc18 0%,
    #53fc18 66.6%,
    #f5b84a 66.6%,
    #f5b84a 85%,
    #ff4d6d 85%,
    #ff4d6d 100%
  );
}

.meter-fill-vertical {
  background: linear-gradient(
    0deg,
    #53fc18 0%,
    #53fc18 66.6%,
    #f5b84a 66.6%,
    #f5b84a 85%,
    #ff4d6d 85%,
    #ff4d6d 100%
  );
}
</style>
