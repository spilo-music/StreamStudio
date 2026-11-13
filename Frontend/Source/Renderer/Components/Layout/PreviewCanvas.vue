<script setup lang="ts">
import { MonitorOff } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { computeViewport } from '@Renderer/Services/PreviewGeometry'
import { chooseCaptureWidth } from '@Renderer/Services/PreviewSizing'
import PreviewOverlay from '@Renderer/Components/Layout/PreviewOverlay.vue'
import type { PreviewMode } from '@Protocol/ProtocolTypes'
import type { PreviewFrameData, Unsubscribe } from '@Renderer/Services/IFrameClient'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const FramesPerSecond = 60
const ResizeDelayMs = 800
const HiddenDelayMs = 1500

const connection = useConnectionStore()
const settings = useSettingsStore()
const ui = useUiStore()
const sourceStore = useSourceStore()
const output = useOutputStore()
const { isOnline } = storeToRefs(connection)

const root = ref<HTMLDivElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const mode = ref<PreviewMode | null>(null)
const hasFrame = ref(false)
let latest: PreviewFrameData | null = null
let animation = 0
let unsubscribe: Unsubscribe | null = null
let requestedWidth = 0
let paused = false
let usingShared = false
let starting = false
let restartWanted = false
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let hiddenTimer: ReturnType<typeof setTimeout> | null = null
let observer: ResizeObserver | null = null

const area = ref({ width: 0, height: 0 })
const fit = computed(() => settings.current.video.previewScaling !== 'Fill')
const viewport = computed(() =>
  computeViewport(
    area.value.width,
    area.value.height,
    sourceStore.canvasWidth,
    sourceStore.canvasHeight,
    fit.value
  )
)
const canvasStyle = computed(() => ({
  left: String(viewport.value.offsetX) + 'px',
  top: String(viewport.value.offsetY) + 'px',
  width: String(sourceStore.canvasWidth * viewport.value.scale) + 'px',
  height: String(sourceStore.canvasHeight * viewport.value.scale) + 'px'
}))

const message = computed(() => {
  if (!isOnline.value) {
    const supervisor = connection.supervisor
    if (supervisor !== null && (supervisor.state === 'Failed' || supervisor.restartCount >= 2)) {
      return t(
        'The background engine could not start. Reinstall StreamStudio, and if it keeps happening send the log files from %APPDATA%/stream-studio-frontend/logs.'
      )
    }
    return t('Waiting for the backend...')
  }
  if (mode.value === 'Unavailable') {
    return t('Preview is not available')
  }
  return hasFrame.value ? '' : t('Starting the preview...')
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
  if (frame.kind === 'signal') {
    const ratio = window.devicePixelRatio
    const width = Math.max(2, Math.round(sourceStore.canvasWidth * viewport.value.scale * ratio))
    const height = Math.max(2, Math.round(sourceStore.canvasHeight * viewport.value.scale * ratio))
    if (window.desktop.drawPreviewSurface(frame.index, width, height)) {
      hasFrame.value = true
    }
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

function wantedWidth(): number {
  return chooseCaptureWidth(sourceStore.canvasWidth * viewport.value.scale, window.devicePixelRatio)
}

async function startShared(): Promise<boolean> {
  const { ipcClient, frameClient } = connection.services
  try {
    const info = await ipcClient.request('Preview.StartShared', {})
    await window.desktop.importPreviewSurface({
      width: info.width,
      height: info.height,
      pixelFormat: info.pixelFormat,
      handles: info.handles as number[]
    })
    usingShared = true
    frameClient.connect()
    return true
  } catch (error) {
    console.warn('Shared preview unavailable:', error)
    usingShared = false
    await window.desktop.releasePreviewSurface().catch(() => undefined)
    await ipcClient.request('Preview.StopShared', {}).catch(() => undefined)
    return false
  }
}

async function restartShared(): Promise<void> {
  if (!usingShared) {
    return
  }
  await window.desktop.releasePreviewSurface().catch(() => undefined)
  usingShared = false
  connection.services.frameClient.disconnect()
  hasFrame.value = false
  await start()
}

async function start(): Promise<void> {
  const { ipcClient, frameClient } = connection.services
  starting = true
  try {
    mode.value = (await ipcClient.request('Preview.GetInfo', {})).mode
    if (mode.value === 'Unavailable') {
      return
    }
    unsubscribe ??= frameClient.onFrame(receive)
    if (mode.value === 'SharedTexture' && (await startShared())) {
      return
    }
    frameClient.connect()
    requestedWidth = wantedWidth()
    await ipcClient.request('Preview.Start', { width: requestedWidth, fps: FramesPerSecond })
  } catch (error) {
    ui.reportError(error)
  } finally {
    starting = false
    if (restartWanted) {
      restartWanted = false
      void restartShared()
    }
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
  if (usingShared) {
    usingShared = false
    void window.desktop.releasePreviewSurface().then(() => {
      if (isOnline.value) {
        return connection.services.ipcClient.request('Preview.StopShared', {})
      }
      return undefined
    })
    return
  }
  if (isOnline.value) {
    void connection.services.ipcClient.request('Preview.Stop', {}).catch(() => undefined)
  }
}

async function resizeStream(): Promise<void> {
  if (
    !isOnline.value ||
    paused ||
    usingShared ||
    mode.value !== 'FrameStream' ||
    wantedWidth() === requestedWidth
  ) {
    return
  }
  try {
    requestedWidth = wantedWidth()
    await connection.services.ipcClient.request('Preview.Start', {
      width: requestedWidth,
      fps: FramesPerSecond
    })
  } catch (error) {
    ui.reportError(error)
  }
}

function measure(): void {
  const element = root.value
  if (element !== null) {
    area.value = { width: element.clientWidth, height: element.clientHeight }
  }
}

function scheduleResize(): void {
  measure()
  if (resizeTimer !== null) {
    clearTimeout(resizeTimer)
  }
  resizeTimer = setTimeout(() => {
    resizeTimer = null
    void resizeStream()
  }, ResizeDelayMs)
}

function handleVisibility(): void {
  if (hiddenTimer !== null) {
    clearTimeout(hiddenTimer)
    hiddenTimer = null
  }
  if (document.visibilityState === 'hidden') {
    hiddenTimer = setTimeout(() => {
      hiddenTimer = null
      if (!paused) {
        paused = true
        stop()
      }
    }, HiddenDelayMs)
    return
  }
  if (paused) {
    paused = false
    if (isOnline.value) {
      void start()
    }
  }
}

watch(
  () => output.previewEpoch,
  () => {
    if (paused || !isOnline.value) {
      return
    }
    if (starting) {
      restartWanted = true
      return
    }
    void restartShared()
  }
)

watch(isOnline, (online) => {
  if (online) {
    void start()
  } else {
    detach()
  }
})

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibility)
  measure()
  if (root.value !== null) {
    observer = new ResizeObserver(scheduleResize)
    observer.observe(root.value)
  }
  if (isOnline.value) {
    void start()
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibility)
  observer?.disconnect()
  if (resizeTimer !== null) {
    clearTimeout(resizeTimer)
  }
  if (hiddenTimer !== null) {
    clearTimeout(hiddenTimer)
  }
  if (animation !== 0) {
    cancelAnimationFrame(animation)
  }
  stop()
})
</script>

<template>
  <div ref="root" class="relative mx-1.5 min-h-0 flex-1 overflow-hidden bg-surface-preview">
    <div class="absolute inset-0 overflow-hidden">
      <canvas id="preview-canvas" ref="canvas" class="absolute" :style="canvasStyle" />
    </div>
    <PreviewOverlay v-if="hasFrame" :fit="fit" />
    <div
      v-if="message !== ''"
      class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-content-muted"
    >
      <MonitorOff :size="28" />
      <span>{{ message }}</span>
    </div>
  </div>
</template>
