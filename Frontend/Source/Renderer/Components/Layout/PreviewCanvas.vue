<script setup lang="ts">
import { MonitorOff, Smartphone } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { computeViewport, phoneCrop } from '@Renderer/Services/PreviewGeometry'
import { enabledDestinations } from '@Renderer/Services/Destinations'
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
const PhoneMaxWidth = 540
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
const phoneCanvas = ref<HTMLCanvasElement | null>(null)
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
const phoneVisible = computed(() =>
  enabledDestinations(settings.current).some((destination) => destination.kind === 'tiktok')
)
const crop = computed(() => phoneCrop(sourceStore.canvasWidth, sourceStore.canvasHeight))
const cropStyle = computed(() => {
  const { scale, offsetX, offsetY } = viewport.value
  const rect = crop.value
  return {
    left: String(offsetX + rect.x * scale) + 'px',
    top: String(offsetY + rect.y * scale) + 'px',
    width: String(rect.width * scale) + 'px',
    height: String(rect.height * scale) + 'px'
  }
})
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

function drawPhone(): void {
  const source = canvas.value
  const target = phoneCanvas.value
  if (source === null || target === null || source.width === 0 || source.height === 0) {
    return
  }
  const rect = phoneCrop(source.width, source.height)
  const width = Math.max(2, Math.round(Math.min(rect.width, PhoneMaxWidth)))
  const height = Math.round((width * 16) / 9)
  if (target.width !== width || target.height !== height) {
    target.width = width
    target.height = height
  }
  target
    .getContext('2d')
    ?.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height)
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
      if (phoneVisible.value) {
        drawPhone()
      }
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
  if (phoneVisible.value) {
    drawPhone()
  }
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
  <div class="mx-1.5 flex min-h-0 flex-1 gap-1.5" style="container-type: size">
    <div ref="root" class="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-surface-preview">
      <div class="absolute inset-0 overflow-hidden">
        <canvas id="preview-canvas" ref="canvas" class="absolute" :style="canvasStyle" />
      </div>
      <div
        v-if="phoneVisible && hasFrame"
        class="pointer-events-none absolute border-x border-dashed border-white/50"
        :style="cropStyle"
      />
      <PreviewOverlay v-if="hasFrame" :fit="fit" />
      <div
        v-if="message !== ''"
        class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-content-muted"
      >
        <MonitorOff :size="28" />
        <span>{{ message }}</span>
      </div>
    </div>
    <div
      v-if="phoneVisible"
      class="flex min-h-0 shrink-0 flex-col items-center gap-1 bg-surface-preview p-1.5"
      style="width: min(38cqw, calc((100cqh - 2.5rem) * 9 / 16 + 0.75rem))"
    >
      <div class="flex items-center gap-1 text-2xs text-content-muted">
        <Smartphone :size="12" />
        <span>{{ t('TikTok phone view') }}</span>
      </div>
      <div
        class="min-h-0 w-full overflow-hidden rounded-xl border-2 border-white/25 bg-black"
        style="aspect-ratio: 9 / 16"
      >
        <canvas ref="phoneCanvas" class="block h-full w-full" />
      </div>
    </div>
  </div>
</template>
