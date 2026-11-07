<script setup lang="ts">
import { MonitorOff } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PreviewOverlay from '@Renderer/Components/Layout/PreviewOverlay.vue'
import type { PreviewMode } from '@Protocol/ProtocolTypes'
import type { PreviewFrameData, Unsubscribe } from '@Renderer/Services/IFrameClient'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

const PreviewWidth = 1920
const FramesPerSecond = 60

const connection = useConnectionStore()
const settings = useSettingsStore()
const ui = useUiStore()
const { isOnline } = storeToRefs(connection)

const canvas = ref<HTMLCanvasElement | null>(null)
const mode = ref<PreviewMode | null>(null)
const hasFrame = ref(false)
let latest: PreviewFrameData | null = null
let animation = 0
let unsubscribe: Unsubscribe | null = null

const fitClass = computed(() =>
  settings.current.video.previewScaling === 'Fill' ? 'object-cover' : 'object-contain'
)

const message = computed(() => {
  if (!isOnline.value) {
    return 'Waiting for the backend...'
  }
  if (mode.value === 'Unavailable') {
    return 'Preview is not available'
  }
  return hasFrame.value ? '' : 'Starting the preview...'
})

function release(frame: PreviewFrameData | null): void {
  if (frame?.kind === 'video') {
    frame.frame.close()
  }
}

function draw(): void {
  animation = 0
  const frame = latest
  const element = canvas.value
  latest = null
  if (frame === null) {
    return
  }
  if (element === null) {
    release(frame)
    return
  }
  if (element.width !== frame.width || element.height !== frame.height) {
    element.width = frame.width
    element.height = frame.height
  }
  const context = element.getContext('2d')
  if (frame.kind === 'raw') {
    context?.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0)
  } else {
    context?.drawImage(frame.frame, 0, 0)
    frame.frame.close()
  }
  hasFrame.value = true
}

function receive(frame: PreviewFrameData): void {
  release(latest)
  latest = frame
  if (animation === 0) {
    animation = requestAnimationFrame(draw)
  }
}

async function start(): Promise<void> {
  const { ipcClient, frameClient } = connection.services
  try {
    mode.value = (await ipcClient.request('Preview.GetInfo', {})).mode
    if (mode.value === 'Unavailable') {
      return
    }
    unsubscribe ??= frameClient.onFrame(receive)
    frameClient.connect()
    await ipcClient.request('Preview.Start', { width: PreviewWidth, fps: FramesPerSecond })
  } catch (error) {
    ui.reportError(error)
  }
}

function detach(): void {
  unsubscribe?.()
  unsubscribe = null
  connection.services.frameClient.disconnect()
  release(latest)
  latest = null
  hasFrame.value = false
}

function stop(): void {
  detach()
  if (isOnline.value) {
    void connection.services.ipcClient.request('Preview.Stop', {}).catch(() => undefined)
  }
}

watch(isOnline, (online) => {
  if (online) {
    void start()
  } else {
    detach()
  }
})

onMounted(() => {
  if (isOnline.value) {
    void start()
  }
})

onBeforeUnmount(() => {
  if (animation !== 0) {
    cancelAnimationFrame(animation)
  }
  stop()
})
</script>

<template>
  <div class="relative mx-3 min-h-0 flex-1 bg-surface-preview">
    <div class="absolute inset-0 overflow-hidden">
      <canvas ref="canvas" class="absolute inset-0 h-full w-full" :class="fitClass" />
    </div>
    <PreviewOverlay v-if="hasFrame" :fit="settings.current.video.previewScaling !== 'Fill'" />
    <div
      v-if="message !== ''"
      class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-content-muted"
    >
      <MonitorOff :size="28" />
      <span>{{ message }}</span>
    </div>
  </div>
</template>
