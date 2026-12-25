<script setup lang="ts">
import { videoProfile, profileLabel } from '@Renderer/Services/VideoProfile'
import { recordingTarget } from '@Renderer/Services/RecordingProfiles'
import { MonitorPlay, Play, Square, RefreshCw, SlidersHorizontal } from 'lucide-vue-next'
import type { StreamStartMultiRequest, StreamState } from '@Protocol/ProtocolTypes'
import { useSettingsStore } from '../Stores/SettingsStore'
import LayerControls from '../Components/Layout/LayerControls.vue'
import PreviewOverlay from '../Components/Layout/PreviewOverlay.vue'
import { sceneLayers } from '../Services/SceneLayers'
import { AudioMonitor } from '../Services/AudioMonitor'
import { invoke } from '@tauri-apps/api/core'
import {
  capture,
  channels,
  collection,
  publish,
  filterSettings,
  broadcastState
} from '../Services/NativeStudio'
import {
  WindowKind,
  MovieKind,
  TextKind,
  ColorKind,
  ImageKind,
  SceneCollection,
  sceneKey
} from '../Services/SceneCollection'
import { computed, watch, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useUiStore } from '../Stores/UiStore'
import { useAudioStore } from '../Stores/AudioStore'
import { drawFrame, formatElapsed } from '../Services/CapturePreview'

interface Display {
  id: number
  width: number
  height: number
}
const displays = ref<Display[]>([])
interface Choice {
  id: number
  pid: number
  label: string
}
const choices = ref<Choice[]>([])
const picked = ref<Choice>()
const isWindow = computed(() => collection.video.value === WindowKind)
const hasVideo = computed(() => collection.video.value !== undefined)
const selected = capture.display
const hasLayers = computed(() => collection.composite().layers.some((l) => l.visible))
const ready = computed(() =>
  !hasVideo.value ? hasLayers.value : isWindow.value ? !!picked.value : !!selected.value
)
const title = collection.title
const textLayer = computed(() => collection.current.value.layers.find((l) => l.kind === TextKind))
watch(
  () => [collection.current.value.name, collection.video.value] as const,
  ([name, kind], [old, prev]) => {
    if (name !== old || kind !== prev) {
      choices.value = []
      picked.value = undefined
    }
  }
)
async function titleBitmap({
  text,
  color,
  image
}: {
  text: string
  color: string | undefined
  image?: string
}) {
  if (!text.trim() && !color && !image) return null
  const bitmap = document.createElement('canvas')
  bitmap.width = 384
  bitmap.height = 48
  const ctx = bitmap.getContext('2d')
  if (!ctx) throw new Error('Title renderer unavailable')
  ctx.fillStyle = color ?? '#111827'
  ctx.fillRect(0, 0, 384, 48)
  ctx.fillStyle = '#34d399'
  ctx.fillRect(0, 0, 8, 48)
  ctx.font = '600 22px system-ui'
  ctx.fillStyle = 'white'
  ctx.textBaseline = 'middle'
  if (image) {
    const img = new Image()
    img.src = image
    await img.decode()
    ctx.drawImage(img, 16, 4, 40, 40)
  }
  ctx.fillText(text.trim(), image ? 66 : 20, 24, image ? 306 : 352)
  const bytes = ctx.getImageData(0, 0, 384, 48).data
  for (let i = 0; i < bytes.length; i += 4) {
    const red = bytes[i] ?? 0
    bytes[i] = bytes[i + 2] ?? 0
    bytes[i + 2] = red
  }
  return Array.from(bytes)
}
// Exercise persistence using a separate test key. Never edit the user's collection.
function probeOverlay() {
  const key = sceneKey + '.probe'
  const storage = {
    getItem: () => localStorage.getItem(key),
    setItem: (_: string, value: string) => {
      localStorage.setItem(key, value)
    }
  }
  localStorage.removeItem(key)
  try {
    const scene = new SceneCollection(storage)
    scene.add(TextKind, 'StreamStudio · Metal')
    scene.add(ColorKind, 'Color')
    scene.setProperties('Color', { value: '#111827' })
    const logo = document.createElement('canvas')
    logo.width = logo.height = 40
    const ctx = logo.getContext('2d')
    if (!ctx) throw new Error('Missing canvas')
    ctx.fillStyle = '#34d399'
    ctx.fillRect(6, 6, 28, 28)
    scene.add(ImageKind, 'Logo')
    scene.setProperties('Logo', { value: logo.toDataURL() })
    return new SceneCollection(storage).overlay.value
  } finally {
    localStorage.removeItem(key)
  }
}
const settings = useSettingsStore()
const selectedProfile = computed(() => videoProfile(settings.current.video))
const sessionProfile = ref(selectedProfile.value)
const fillPreview = computed(() => settings.current.video.previewScaling === 'Fill')
const optionsOpen = ref(false)
const { destinationId } = capture
let lastState: StreamState = 'Idle'
const retryStatus = ref('')
const busy = capture.busy
const ui = useUiStore()
const audio = useAudioStore()
const micUnavailable = ref(false)
let meterTimer = 0
let readings = 0
let hidden = false
function recordingActive() {
  return capture.recording.value
}
function outputBusy() {
  return busy.value
}
async function meters(token: number) {
  try {
    if (streaming.value && (await invoke<boolean>('stream_failed'))) {
      streaming.value = false
      error.value = 'Local stream disconnected. Recording continues.'
    }
    if (destinationId.value && !busy.value) {
      const id = destinationId.value
      const [state, rate, attempt, limit] =
        await invoke<[StreamState, number, number, number]>('broadcast_status')
      if (token !== generation || id !== destinationId.value || outputBusy()) {
        if (token === generation) meterTimer = window.setTimeout(() => void meters(token), 50)
        return
      }
      capture.rate.value = state === 'Live' ? rate : 0
      retryStatus.value =
        state === 'Reconnecting' ? 'Retry ' + String(attempt) + ' / ' + String(limit) : ''
      if (state !== lastState) {
        lastState = state
        const reason =
          state === 'Failed'
            ? (limit > 0 && attempt === limit
                ? 'Stream stopped after ' + String(attempt) + ' retries.'
                : 'Stream failed. Check the server and key.') +
              (recordingActive() ? ' Recording continues.' : '')
            : ''
        if (reason) error.value = reason
        broadcastState(id, state, reason)
        if (reason) {
          await stopOutput(true, true)
          if (token !== generation) return
        }
      }
    }
    const { levels, microphoneDisconnected } = await invoke<{
      levels: [number, number][]
      microphoneDisconnected: boolean
    }>('audio_levels')
    if (token !== generation) return
    micUnavailable.value = microphoneDisconnected
    if (levels.some(([peak]) => peak > -90)) readings++
    publish('Audio.LevelsUpdated', {
      levels: channels.map((c, i) => ({
        name: c.name,
        peakDb: levels[i]?.[0] ?? -100,
        rmsDb: levels[i]?.[1] ?? -100
      }))
    })
  } catch (e) {
    if (token === generation) ui.reportError(e)
  }
  if (token === generation) meterTimer = window.setTimeout(() => void meters(token), 50)
}
const active = ref<'preview' | 'encoding' | null>(null)
const error = ref('')
const saved = ref('')
const canvas = ref<HTMLCanvasElement>()
const calibrating = ref(false)
const elapsed = ref(0)
const metal = ref(true)
const editing = ref(false)
function isEditing() {
  return editing.value
}
async function toggleLayout() {
  editing.value = !editing.value
  if (isEditing()) await invoke('clear_preview')
}
let submitted = 0
let presented = 0
let fallbackReason = ''
let started = 0
let timer = 0
let generation = 0

async function refresh() {
  busy.value = true
  error.value = ''
  try {
    if (isWindow.value) {
      picked.value = undefined
      choices.value = await invoke<Choice[]>('capture_windows')
      if (!choices.value.length) error.value = 'No eligible window available.'
      return
    }
    displays.value = await invoke<Display[]>('displays')
    if (!displays.value.some((d) => d.id === selected.value)) {
      const next = collection.current.value.requireDisplayChoice ? undefined : displays.value[0]?.id
      if (next !== selected.value) selected.value = next
    }
    if (!displays.value.length) error.value = 'No display available.'
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

async function preview(token: number) {
  try {
    if (token !== generation || !canvas.value) return
    const now = performance.now()
    if (now - started - elapsed.value >= 200) elapsed.value = now - started
    if (ui.dialog !== null) {
      if (!hidden) {
        hidden = true
        await invoke('clear_preview')
      }
      if (token === generation) timer = window.setTimeout(() => void preview(token), 100)
      return
    }
    hidden = false
    if (metal.value && !editing.value) {
      const { x, y, width, height } = canvas.value.getBoundingClientRect()
      try {
        const sent = await invoke<boolean>('gpu_frame', {
          bounds: {
            x,
            y,
            width,
            height,
            viewport: window.innerWidth,
            fill: fillPreview.value,
            viewport_height: window.innerHeight
          }
        })
        if (token !== generation) return
        if (isEditing()) await invoke('clear_preview')
        if (sent) submitted++
      } catch (e) {
        if (token !== generation) return
        if (!String(e).startsWith('GPU:')) throw e
        fallbackReason = String(e)
        metal.value = false
        await invoke('clear_preview')
      }
    } else {
      const frame = await invoke<ArrayBuffer>('frame')
      if (token !== generation) return
      if (frame.byteLength) drawFrame(canvas.value, frame)
    }
    if (token === generation)
      timer = window.setTimeout(
        () => void preview(token),
        editing.value ? 33 : metal.value ? Math.max(0, 15 - (performance.now() - now)) : 80
      )
  } catch (e) {
    if (token === generation) {
      error.value = String(e)
      await stop()
    }
  }
}

async function calibrate() {
  busy.value = true
  calibrating.value = true
  error.value = ''
  saved.value = ''
  try {
    saved.value = await invoke<string>('calibration_clip')
  } catch (e) {
    error.value = String(e)
  } finally {
    calibrating.value = false
    busy.value = false
  }
}

const monitorRoute = ref(0)
const monitor = new AudioMonitor()
const port = ref<number | null>(null)
const streaming = ref(false)
const hasMovies = computed(() =>
  collection.composite().layers.some((l) => l.kind === MovieKind && l.visible)
)
async function playback(kind: 'Pause' | 'Play' | 'Restart') {
  try {
    await invoke('scene_action', { action: { kind } })
    capture.paused.value = kind === 'Pause'
  } catch (e) {
    ui.reportError(e)
  }
}
function closeMonitor() {
  monitorRoute.value = 0
  for (const c of [...channels, ...audio.channels]) c.monitoring = false
  monitor.stop()
}
async function setMonitor(route: number) {
  if (!route) {
    closeMonitor()
    return
  }
  const running = monitorRoute.value !== 0
  monitorRoute.value = route
  if (running) return
  try {
    await monitor.start(
      (e) => {
        closeMonitor()
        ui.reportError(e)
      },
      () => monitorRoute.value
    )
  } catch (e) {
    closeMonitor()
    throw e
  }
}
async function toggleMonitor() {
  try {
    await setMonitor(monitorRoute.value ? 0 : 4)
  } catch (e) {
    ui.reportError(e)
  }
}
let layerTest = false
let probePort: number | null = null
let probeScene: SceneCollection | undefined
async function start(
  record: boolean,
  probe = false,
  request?: StreamStartMultiRequest,
  quality = settings.current.output.recordingQuality
) {
  optionsOpen.value = false
  const destination = request?.destinations[0]
  const output = settings.current.output
  const recording_kbps = recordingTarget(quality)
  const broadcast = destination
    ? {
        url: destination.url,
        key: destination.key,
        bitrate: request.bitrateKbps,
        keySeconds: output.keyframeIntervalSeconds,
        audio: output.audioBitrateKbps,
        dynamic: settings.current.stream.dynamicBitrate ?? true,
        retries: probe ? 4 : output.reconnect ? output.reconnectMaxRetries : 0,
        delay: probe ? 1 : output.reconnectDelaySeconds
      }
    : null
  busy.value = true
  error.value = ''
  saved.value = ''
  try {
    if (capture.encoding.value) {
      if (broadcast && destination) {
        if (destinationId.value) throw new Error('Already streaming')
        await invoke('change_output', { action: { Publish: broadcast } })
        destinationId.value = destination.id
        lastState = 'Starting'
        broadcastState(destinationId.value, lastState)
      } else if (record && !capture.recording.value) {
        await invoke('change_output', {
          action: { Record: recording_kbps },
          recordingFolder: output.recordingPath
        })
        capture.recording.value = true
      }
      return
    }
    editing.value = false
    const profile = selectedProfile.value
    if (!profile) throw Error('Invalid video settings')
    sessionProfile.value = profile
    metal.value = true
    submitted = 0
    fallbackReason = ''
    if (!probe && !ready.value) throw new Error('Choose a visible display or window first.')
    const fixture = probe ? await invoke<string | null>('layer_fixture') : null
    capture.paused.value = false
    if (fixture) {
      probePort = await invoke<number | null>('studio_probe_port')
      layerTest = true
      const scene = new SceneCollection()
      scene.removeLayer('Display Capture')
      for (const name of ['Base', 'Inset']) {
        scene.add(MovieKind, name)
        scene.update(name, { value: fixture, volume: 50 })
      }
      scene.geometry('Inset', { x: 0, y: 0, width: 480, height: 270 })
      scene.add(ColorKind, 'Background')
      scene.add(TextKind, 'Studio Layers')
      probeScene = scene
      await invoke('start', {
        output: { recording_kbps, record, port: probePort, broadcast, filters: filterSettings() },
        target: { kind: 'Studio' },
        layers: sceneLayers(scene.current.value),
        gains: [null, null],
        delays: [0, 0]
      })
    } else if (probe) await invoke('start_probe', { title: await titleBitmap(probeOverlay()) })
    else
      await invoke('start', {
        target: !hasVideo.value
          ? { kind: 'Studio' }
          : isWindow.value
            ? { kind: 'Window', id: picked.value?.id, pid: picked.value?.pid }
            : { kind: 'Display', id: selected.value },
        layers: sceneLayers(collection.composite()),
        output: {
          profile,
          recording_folder: output.recordingPath,
          mic_device: channels[1]?.deviceId === 'default' ? null : channels[1]?.deviceId,
          recording_kbps,
          record,
          port: record && port.value ? port.value : null,
          broadcast,
          filters: filterSettings()
        },
        gains: channels.map((c) => (c.muted ? null : c.volume)),
        delays: channels.map((c) => c.syncOffsetMs)
      })
    if (destination) {
      destinationId.value = destination.id
      lastState = 'Starting'
      broadcastState(destinationId.value, lastState)
    }
    streaming.value = record && !!(probePort ?? port.value)
    capture.recording.value = record
    const encoding = record || !!broadcast
    active.value = encoding ? 'encoding' : 'preview'
    capture.active.value = true
    capture.enabled = new Set(channels.filter((c) => !c.muted).map((c) => c.name))
    started = performance.now()
    elapsed.value = 0
    await nextTick()
    void preview(++generation)
    if (encoding) void meters(generation)
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

async function stopOutput(stream = false, failed = false) {
  if (busy.value) throw new Error('Output busy')
  if (stream ? !destinationId.value : !capture.recording.value) return
  if (!destinationId.value || !capture.recording.value) {
    if (failed) destinationId.value = ''
    await stop()
    return
  }
  busy.value = true
  try {
    if (stream) {
      await invoke('change_output', { action: 'Disconnect' })
      retryStatus.value = ''
      if (!failed) broadcastState(destinationId.value, 'Idle')
      destinationId.value = ''
      capture.rate.value = 0
    } else {
      saved.value = await invoke<string>('change_output', { action: 'Finish' })
      capture.recording.value = false
      streaming.value = false
    }
  } finally {
    busy.value = false
  }
}
async function stop() {
  closeMonitor()
  retryStatus.value = ''
  streaming.value = false
  generation++
  clearTimeout(timer)
  clearTimeout(meterTimer)
  busy.value = true
  try {
    // A final control change can still be queued on the Tauri worker.
    await Promise.allSettled(capture.pendingTransforms)
    presented = await invoke<number>('clear_preview').catch(() => 0)
    saved.value = (await invoke<string | null>('stop')) ?? saved.value
  } catch (e) {
    error.value = [error.value, String(e)].filter(Boolean).join(' · ')
  } finally {
    if (destinationId.value) {
      broadcastState(destinationId.value, 'Idle')
      destinationId.value = ''
      capture.rate.value = 0
    }
    capture.active.value = false
    capture.recording.value = false
    micUnavailable.value = false
    audio.clearLevels()
    active.value = null
    busy.value = false
  }
}

onMounted(async () => {
  capture.start = async (request) => {
    if (busy.value) throw new Error('Output busy')
    if (capture.encoding.value) {
      await start(!request, false, request)
      if (error.value) throw new Error(error.value)
      return
    }
    if (active.value) await stop()
    if (!hasLayers.value) {
      error.value = 'Add a visible source.'
      return
    }
    if (!ready.value) {
      await refresh()
      if (isWindow.value || !selected.value) return
    }
    await start(!request, false, request)
    if (request && error.value) throw new Error(error.value)
  }
  capture.stop = stopOutput
  capture.monitor = setMonitor
  await stop()
  const duration = await invoke<number>('live_probe')
  if (!duration) return
  const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))
  await pause(600)
  ui.openDialog('Settings')
  await pause(300)
  const settingsReady = document.querySelectorAll('[role="dialog"] nav button').length === 7
  ui.closeDialog()
  await pause(350)
  if (
    document.querySelectorAll('.studio-grid .widget-card').length !== 4 ||
    !settingsReady ||
    audio.channels.length !== 2
  ) {
    error.value = 'Studio panels, settings or mixer missing'
  } else {
    const testPort = await invoke<number | null>('rtmp_probe_port')
    const split = testPort && (await invoke<boolean>('split_probe'))
    await start(
      !split,
      true,
      testPort
        ? {
            bitrateKbps: 4000,
            destinations: [
              {
                id: 'Loopback',
                protocol: 'Rtmp',
                url: `rtmp://127.0.0.1:${String(testPort)}/live`,
                key: 'fixture'
              }
            ]
          }
        : undefined
    )
    if (split && active.value) {
      await pause(1800)
      const recordingNow = () => capture.recording.value
      if (lastState !== 'Live' || recordingNow()) throw new Error('Stream-only start failed')
      await capture.start()
      await pause(2200)
      await capture.stop()
      const first = saved.value
      if (!first || !capture.rate.value) throw new Error('Stream interrupted')
      await pause(900)
      await start(true, false, undefined, 'Indistinguishable Quality')
      await pause(1000)
      await capture.stop(true)
      if (!recordingNow() || capture.rate.value) throw new Error('Recording interrupted')
      await pause(1100)
      await capture.start({
        bitrateKbps: 600,
        destinations: [
          {
            id: 'Second',
            protocol: 'Rtmp',
            url: `rtmp://127.0.0.1:${String(testPort + 1)}/live`,
            key: 'fixture'
          }
        ]
      })
      await pause(2100)
      if (!capture.rate.value) throw new Error('Stream restart failed')
      await capture.stop(true)
      await pause(900)
      await capture.stop()
      saved.value = first + ' ' + saved.value
    }
  }
  if (active.value) {
    const token = generation
    if (probePort && probeScene) {
      await invoke('monitor_pcm', { enabled: true })
      let signal = false
      for (let i = 0; i < 24; i++) {
        await pause(40)
        const mix = new Int16Array(await invoke<ArrayBuffer>('monitor_pcm', { enabled: true }))
        if (mix.some((sample) => Math.abs(sample) > 1000)) signal = true
      }
      await invoke('monitor_pcm', { enabled: false })
      if (!signal) error.value = 'Missing monitor signal'
      await invoke('scene_action', { action: { kind: 'Pause' } })
      await pause(800)
      await invoke('scene_action', { action: { kind: 'Play' } })
      await pause(1100)
      await invoke('scene_action', { action: { kind: 'Restart' } })
      await pause(950)
      probeScene.transform('Base', { key: 1, strength: 60, saturation: 40, brightness: 5 })
      probeScene.update('Studio Layers', { value: 'Studio Effects' })
      for (const transition of ['fade', 'slide', 'swipe', 'cut']) {
        probeScene.update('Background', { value: transition === 'slide' ? '#ff0000' : '#008080' })
        await invoke('scene_action', {
          action: {
            kind: 'Switch',
            transition,
            duration: 450,
            layers: sceneLayers(probeScene.current.value)
          }
        })
        await pause(960)
      }
    } else if (layerTest) {
      await pause(1500)
      await toggleLayout()
      await pause(500)
      await invoke('move_layer', {
        name: 'Inset',
        rect: { x: 960, y: 540, width: 960, height: 540 }
      })
      await pause(500)
      await toggleLayout()
      await pause(750)
      await invoke('move_layer', {
        name: 'Inset',
        rect: { x: 1050, y: 300, width: 600, height: 600 },
        effects: { rotation: 90, left: 50, right: 0, top: 0, bottom: 0, opacity: 65 }
      })
      await pause(duration - 3250)
    } else await pause(duration)
    if (token === generation) await stop()
  }
  await invoke('probe_done', {
    frames: submitted,
    presented,
    success: !error.value && !fallbackReason,
    readings,
    message: [fallbackReason, error.value, saved.value].filter(Boolean).join(' ')
  })
})
onBeforeUnmount(() => {
  closeMonitor()
  generation++
  clearTimeout(timer)
  clearTimeout(meterTimer)
})
</script>
<template>
  <Teleport defer to="#preview-tools">
    <template v-if="!active">
      <select
        v-if="isWindow && choices.length"
        v-model="picked"
        aria-label="Window"
        :disabled="busy"
        class="max-w-48 truncate rounded bg-surface-field p-1.5"
      >
        <option :value="undefined" disabled>Select window</option>
        <option v-for="item in choices" :key="item.id" :value="item">{{ item.label }}</option>
      </select>
      <select
        v-if="!isWindow && hasVideo && displays.length"
        v-model="selected"
        aria-label="Display"
        :disabled="busy"
        class="max-w-48 truncate rounded bg-surface-field p-1.5"
      >
        <option :value="undefined" disabled>Select display</option>
        <option v-for="(d, i) in displays" :key="d.id" :value="d.id">
          Display {{ i + 1 }} · {{ d.width }} × {{ d.height }}
        </option>
      </select>
      <button
        v-if="hasVideo"
        class="inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-content-secondary hover:bg-surface-hover"
        :disabled="busy"
        @click="refresh"
      >
        <RefreshCw :size="13" />{{ isWindow ? 'Windows' : 'Displays' }}
      </button>
      <button
        aria-label="Preview options"
        title="Preview options"
        :aria-pressed="optionsOpen"
        class="rounded p-1.5 hover:bg-surface-hover"
        @click="optionsOpen = !optionsOpen"
      >
        <SlidersHorizontal :size="15" />
      </button>
      <button
        v-if="ready"
        class="inline-flex items-center gap-1.5 rounded bg-surface-hover px-3 py-1.5"
        :disabled="busy"
        @click="start(false)"
      >
        <Play :size="12" /> Preview
      </button>
    </template>
    <template v-else>
      <span class="text-content-muted"
        >{{ editing ? 'Edit' : metal ? 'Metal' : 'Canvas' }} ·
        {{ profileLabel(sessionProfile) }} FPS</span
      >
      <span class="tabular-nums">{{ formatElapsed(elapsed) }}</span>
      <span v-if="retryStatus">{{ retryStatus }}</span>
      <span v-if="streaming" class="text-green-400">Local stream</span>
      <button
        v-if="active === 'encoding'"
        title="Use headphones to avoid microphone feedback"
        class="rounded bg-surface-hover px-2 py-1.5"
        @click="toggleMonitor"
      >
        {{ monitorRoute ? 'Stop monitor' : 'Monitor' }}
      </button>
      <template v-if="hasMovies">
        <button
          class="rounded bg-surface-hover px-2 py-1.5"
          @click="playback(capture.paused.value ? 'Play' : 'Pause')"
        >
          {{ capture.paused.value ? 'Resume' : 'Pause' }}
        </button>
        <button class="rounded bg-surface-hover px-2 py-1.5" @click="playback('Restart')">
          Restart
        </button>
      </template>
      <button class="rounded bg-surface-hover px-2 py-1.5" @click="toggleLayout">
        {{ editing ? 'Done' : 'Edit layout' }}
      </button>
      <button
        v-if="active === 'preview'"
        :disabled="busy"
        class="inline-flex items-center gap-1.5 rounded bg-surface-hover px-2 py-1.5"
        @click="stop"
      >
        <Square :size="11" />Stop
      </button>
    </template>
  </Teleport>
  <div class="mx-1.5 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <div class="relative min-h-0 flex-1 overflow-hidden bg-surface-preview">
      <canvas
        v-if="active"
        id="preview-canvas"
        ref="canvas"
        :style="{ visibility: metal && !editing ? 'hidden' : 'visible' }"
        class="absolute inset-0 h-full w-full"
        :class="fillPreview ? 'object-cover' : 'object-contain'"
      />
      <div
        v-else
        class="absolute inset-0 flex items-center justify-center"
        style="container-type: size"
      >
        <button
          class="flex aspect-video max-h-full max-w-full flex-col items-center justify-center gap-2 rounded-sm border border-white/10 bg-white/[0.025] text-xs text-content-muted hover:bg-white/[0.045]"
          style="width: min(100cqw, 177.777cqh)"
          :aria-busy="busy"
          :disabled="busy || !hasLayers"
          @click="ready ? start(false) : refresh()"
        >
          <MonitorPlay :size="28" :stroke-width="1.5" />
          <span class="text-content-secondary">{{
            !hasLayers
              ? 'Add a visible source'
              : ready
                ? 'Start preview'
                : isWindow
                  ? 'Choose a window above'
                  : displays.length
                    ? 'Choose a display above'
                    : 'Find displays'
          }}</span>
          <span class="text-2xs">{{ profileLabel(selectedProfile) }} FPS</span>
        </button>
      </div>
      <PreviewOverlay
        v-if="active && editing && sessionProfile"
        :profile="sessionProfile.recording ? { width: 1920, height: 1080 } : sessionProfile"
        :fit="!fillPreview"
      />
    </div>
    <div
      v-if="optionsOpen && !active"
      class="flex max-h-24 flex-wrap items-center justify-center gap-3 overflow-auto px-2 py-2 text-xs"
    >
      <button v-if="textLayer" :disabled="busy" @click="ui.openSourceProperties(textLayer.name)">
        Edit text
      </button>
      <input
        v-else
        v-model="title"
        type="text"
        maxlength="48"
        :disabled="busy"
        class="w-52 rounded bg-surface-field p-1.5"
        aria-label="Lower third"
        placeholder="Optional title"
      />
      <label
        >Local test port
        <input
          type="number"
          :value="port ?? ''"
          class="w-20 rounded bg-surface-field p-1.5"
          min="1024"
          max="65535"
          placeholder="Off"
          @change="port = Number(($event.target as HTMLInputElement).value) || null"
      /></label>
      <button :disabled="busy" class="rounded bg-surface-hover px-2 py-1.5" @click="calibrate">
        {{ calibrating ? 'Encoding…' : 'Create test clip' }}
      </button>
    </div>
    <div v-if="active && editing && !layerTest" class="max-h-[42%] shrink-0 overflow-y-auto">
      <LayerControls />
    </div>
    <p v-if="micUnavailable" role="alert" class="shrink-0 px-2 py-1 text-xs text-amber-400">
      Microphone unavailable. Output continues without it. Stop all outputs and reconnect or select
      a microphone before restarting.
    </p>
    <p v-if="error" class="truncate px-2 py-1 text-xs" :title="error">{{ error }}</p>
    <p v-if="saved" class="truncate px-2 py-1 text-xs" :title="saved">{{ saved }}</p>
  </div>
</template>
