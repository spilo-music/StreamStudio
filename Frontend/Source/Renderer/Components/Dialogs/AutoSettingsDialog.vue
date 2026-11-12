<script setup lang="ts">
import { Check, Circle, Loader2, TriangleAlert } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import ProgressBar from 'primevue/progressbar'
import { computed, onBeforeUnmount } from 'vue'
import type { AppSettings } from '@Renderer/Models/SettingsModel'
import { describeChanges, recommend } from '@Renderer/Services/AutoSettings'
import type { Recommendation } from '@Renderer/Services/AutoSettings'
import { useSystemStore } from '@Renderer/Stores/SystemStore'
import { t } from '@Renderer/Services/I18n'

const props = defineProps<{ settings: AppSettings }>()
const emit = defineEmits<{ apply: [recommendation: Recommendation]; close: [] }>()

const system = useSystemStore()
const { phase, progress, hardware, network, error } = storeToRefs(system)

const recommendation = computed(() => {
  if (hardware.value === null || network.value === null) {
    return null
  }
  const kinds = props.settings.stream.destinations
    .filter((destination) => destination.enabled)
    .map((destination) => destination.kind)
  return recommend(hardware.value, network.value, kinds)
})

const rows = computed(() =>
  recommendation.value === null ? [] : describeChanges(props.settings, recommendation.value)
)

const percent = computed(() => {
  if (progress.value === null) {
    return 0
  }
  const share = progress.value.stage === 'latency' ? 0.1 : 0.1 + 0.9 * progress.value.fraction
  return Math.round(share * 100)
})

const steps = computed(() => {
  const order = ['hardware', 'network', 'done']
  const index = order.indexOf(phase.value)
  return [
    { label: t('Checking your computer'), state: index > 0 ? 'done' : 'active' },
    {
      label: t('Measuring your internet upload speed'),
      state: index > 1 ? 'done' : index === 1 ? 'active' : 'waiting'
    },
    { label: t('Choosing the most stable settings'), state: index > 1 ? 'done' : 'waiting' }
  ]
})

const running = computed(() => phase.value === 'hardware' || phase.value === 'network')

function start(): void {
  void system.run()
}

function close(): void {
  void system.cancel()
  emit('close')
}

function apply(): void {
  if (recommendation.value !== null) {
    emit('apply', recommendation.value)
  }
}

onBeforeUnmount(() => {
  system.reset()
})
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Automatic settings')"
    :draggable="false"
    :style="{ width: '34rem', maxWidth: '94vw' }"
    @update:visible="close"
  >
    <div v-if="phase === 'idle'" class="flex flex-col gap-3">
      <p class="text-content-secondary">
        {{
          t(
            'StreamStudio checks your processor, graphics card and memory, then measures your internet upload speed. From that it picks the video bitrate, resolution, frame rate and encoder that stay stable for the platforms you have turned on.'
          )
        }}
      </p>
      <p class="text-2xs text-content-muted">
        {{
          t(
            'The speed test uploads about 8 seconds of dummy data to the nearest Measurement Lab (M-Lab) server, an open research platform that measures the real internet. The server counts what actually arrives, so your own computer cannot skew the result. M-Lab publishes test results, including your IP address, as open data. Nothing else from your computer is sent. You see the result before anything changes.'
          )
        }}
      </p>
      <div class="mt-2 flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Cancel')" @click="close" />
        <Button :label="t('Start test')" @click="start" />
      </div>
    </div>

    <div v-else-if="running" class="flex flex-col gap-4">
      <ul class="flex flex-col gap-2.5">
        <li v-for="step in steps" :key="step.label" class="flex items-center gap-2.5">
          <Check v-if="step.state === 'done'" :size="16" class="text-status-success" />
          <Loader2 v-else-if="step.state === 'active'" :size="16" class="animate-spin" />
          <Circle v-else :size="16" class="text-content-muted" />
          <span :class="step.state === 'waiting' ? 'text-content-muted' : ''">{{
            step.label
          }}</span>
        </li>
      </ul>
      <div v-if="phase === 'network'" class="flex flex-col gap-1.5">
        <ProgressBar :value="percent" :show-value="false" class="!h-1.5" />
        <div class="flex justify-between text-2xs text-content-muted">
          <span>{{
            progress?.stage === 'latency' ? t('Testing latency') : t('Testing upload')
          }}</span>
          <span v-if="progress && progress.stage === 'upload'" class="tabular-nums">
            {{ progress.mbps.toFixed(1) }} Mbps
          </span>
        </div>
      </div>
      <div class="flex justify-end">
        <Button text severity="secondary" :label="t('Cancel')" @click="close" />
      </div>
    </div>

    <div v-else-if="phase === 'error'" class="flex flex-col gap-3">
      <p class="flex items-start gap-2 text-status-live">
        <TriangleAlert :size="16" class="mt-0.5 shrink-0" />
        <span>{{ error }}</span>
      </p>
      <p class="text-2xs text-content-muted">
        {{ t('Check your internet connection and try again. Nothing was changed.') }}
      </p>
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Close')" @click="close" />
        <Button :label="t('Try again')" @click="start" />
      </div>
    </div>

    <div
      v-else-if="recommendation !== null && hardware !== null && network !== null"
      class="flex flex-col gap-3"
    >
      <div class="grid grid-cols-2 gap-2 text-2xs">
        <div class="rounded-md bg-surface-raised p-2.5">
          <div class="mb-0.5 text-content-muted">{{ t('Internet') }}</div>
          <div class="text-[13px] font-semibold tabular-nums">
            {{ t('{mbps} Mbps upload', { mbps: network.uploadMbps.toFixed(1) }) }}
          </div>
          <div class="text-content-muted tabular-nums">
            {{
              t('{ping} ms ping, {jitter} ms jitter', {
                ping: Math.round(network.latencyMs),
                jitter: Math.round(network.jitterMs)
              })
            }}
          </div>
          <div v-if="network.server !== ''" class="text-content-muted">
            {{ t('Measured against {server}', { server: network.server }) }}
          </div>
        </div>
        <div class="rounded-md bg-surface-raised p-2.5">
          <div class="mb-0.5 text-content-muted">{{ t('Computer') }}</div>
          <div class="truncate text-[13px] font-semibold" :title="hardware.cpuModel">
            {{
              t('{threads} threads, {ram} GB', {
                threads: hardware.cpuThreads,
                ram: hardware.ramGb
              })
            }}
          </div>
          <div class="truncate text-content-muted">{{ recommendation.encoderLabel }}</div>
        </div>
      </div>

      <table class="w-full text-left">
        <thead>
          <tr class="text-2xs text-content-muted">
            <th class="py-1 font-normal">{{ t('Setting') }}</th>
            <th class="py-1 font-normal">{{ t('Now') }}</th>
            <th class="py-1 font-normal">{{ t('Recommended') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label" class="border-t border-white/5">
            <td class="py-1.5 text-content-secondary">{{ row.label }}</td>
            <td class="py-1.5 tabular-nums text-content-muted">{{ row.current }}</td>
            <td
              class="py-1.5 tabular-nums"
              :class="row.changed ? 'font-semibold text-status-success' : ''"
            >
              {{ row.next }}
            </td>
          </tr>
        </tbody>
      </table>

      <ul v-if="recommendation.warnings.length > 0" class="flex flex-col gap-1">
        <li
          v-for="line in recommendation.warnings"
          :key="line"
          class="flex items-start gap-1.5 text-2xs text-status-warning"
        >
          <TriangleAlert :size="13" class="mt-px shrink-0" />
          <span>{{ line }}</span>
        </li>
      </ul>
      <ul class="flex flex-col gap-0.5 text-2xs text-content-muted">
        <li v-for="line in recommendation.notes" :key="line">{{ line }}</li>
      </ul>

      <div class="flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Cancel')" @click="close" />
        <Button :label="t('Apply these settings')" @click="apply" />
      </div>
    </div>
  </Dialog>
</template>
